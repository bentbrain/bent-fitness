import { describe, expect, test } from "bun:test";
import {
  addMonths,
  calendarMonth,
  calendarYear,
  dateNav,
  dateNavCopy,
  dateShortcuts,
  dateStep,
  dayLabel,
  earliestDay,
  firstDay,
  isChoosableDay,
  keepsToCalendar,
  lastDay,
  longDay,
  monthOf,
  relativeDay,
  shortDay,
  stepDay,
  weekLabel,
  weekRange,
} from "../src/date-nav";

// Sunday 6 December 2026, as in the design.
const today = "2026-12-06";

describe("day names", () => {
  test("short and long dates add the year only outside this year", () => {
    expect(shortDay("2026-12-04", today)).toBe("Fri 4 Dec");
    expect(shortDay("2025-12-04", today)).toBe("Thu 4 Dec 2025");
    expect(longDay("2026-12-06", today)).toBe("Sunday 6 December");
    expect(longDay("2027-01-01", today)).toBe("Friday 1 January 2027");
  });

  test("relative days", () => {
    expect(relativeDay(today, today)).toBe("Today");
    expect(relativeDay("2026-12-05", today)).toBe("Yesterday");
    expect(relativeDay("2026-12-07", today)).toBe("Tomorrow");
    expect(relativeDay("2026-12-04", today)).toBe("2 days ago");
    expect(relativeDay("2026-12-09", today)).toBe("In 3 days");
  });

  test("dayLabel names today and how far away another day is", () => {
    expect(dayLabel(today, today)).toEqual({
      title: "Today",
      detail: "Sunday 6 December",
    });
    expect(dayLabel("2026-12-04", today)).toEqual({
      title: "Fri 4 Dec",
      detail: "2 days ago",
    });
    expect(dayLabel("2026-12-05", today)).toEqual({
      title: "Sat 5 Dec",
      detail: "Yesterday",
    });
  });
});

describe("week names", () => {
  test("ranges", () => {
    expect(weekRange("2026-11-30", today)).toBe("30 Nov – 6 Dec");
    expect(weekRange("2026-11-16", today)).toBe("16 – 22 Nov");
    expect(weekRange("2025-11-17", today)).toBe("17 – 23 Nov 2025");
    expect(weekRange("2025-12-29", today)).toBe("29 Dec 2025 – 4 Jan");
  });

  test("weekLabel says which week, or gives the range", () => {
    expect(weekLabel("2026-11-30", today)).toEqual({
      title: "This week",
      detail: "30 Nov – 6 Dec",
    });
    expect(weekLabel("2026-11-23", today)).toEqual({
      title: "Last week",
      detail: "23 – 29 Nov",
    });
    expect(weekLabel("2026-12-07", today)).toEqual({
      title: "Next week",
      detail: "7 – 13 Dec",
    });
    expect(weekLabel("2026-11-09", today)).toEqual({
      title: "9 – 15 Nov",
      detail: "3 weeks ago",
    });
    expect(weekLabel("2026-12-21", today).detail).toBe("In 3 weeks");
  });
});

describe("dateNav", () => {
  test("steps a day on Food and Bodyweight and a week on Week", () => {
    expect(dateStep("food")).toBe(1);
    expect(dateStep("body")).toBe(1);
    expect(dateStep("week")).toBe(7);
  });

  test("today on a day screen has no way back", () => {
    const nav = dateNav("food", today, today);
    expect(nav).toMatchObject({
      away: false,
      title: "Today",
      detail: "Sunday 6 December",
      chooseLabel: "Choose date. Showing today, Sunday 6 December.",
      announcement: "Today, Sunday 6 December",
      back: null,
    });
    expect(nav.previous).toEqual({
      date: "2026-12-05",
      label: "Previous day, Saturday 5 December",
    });
    expect(nav.next.label).toBe("Next day, Monday 7 December");
  });

  test("another day names itself and offers Back to today", () => {
    const nav = dateNav("body", "2026-12-04", today);
    expect(nav).toMatchObject({
      away: true,
      title: "Fri 4 Dec",
      detail: "2 days ago",
      chosen: null,
      chooseLabel: "Choose date. Showing Friday 4 December, 2 days ago.",
      announcement: "Friday 4 December, 2 days ago",
      back: {
        date: today,
        text: "Back to today · Sun 6 Dec",
        label: "Back to today, Sunday 6 December",
      },
    });
  });

  test("Week names the week, and the chosen day when it isn't today", () => {
    expect(dateNav("week", today, today)).toMatchObject({
      title: "This week",
      detail: "30 Nov – 6 Dec",
      chooseLabel: "Choose date. Showing this week, 30 Nov – 6 Dec.",
      chosen: null,
      back: null,
    });
    const nav = dateNav("week", "2026-11-25", today);
    expect(nav).toMatchObject({
      away: true,
      title: "Last week",
      detail: "23 – 29 Nov",
      chosen: "Wed 25 Nov chosen",
      chooseLabel:
        "Choose date. Showing last week, 23 – 29 Nov, Wednesday 25 November chosen.",
      announcement: "Last week, 23 – 29 Nov, Wednesday 25 November chosen",
    });
    expect(nav.previous).toEqual({
      date: "2026-11-18",
      label: "Previous week, 16 – 22 Nov",
    });
    expect(nav.next.date).toBe("2026-12-02");
    // Another day this week still offers the way back.
    expect(dateNav("week", "2026-12-02", today)).toMatchObject({
      title: "This week",
      detail: "30 Nov – 6 Dec",
      chosen: "Wed 2 Dec chosen",
      back: { text: "Back to today · Sun 6 Dec" },
    });
  });

  test("a far week leads with its range", () => {
    expect(dateNav("week", "2026-11-11", today)).toMatchObject({
      title: "9 – 15 Nov",
      detail: "3 weeks ago",
      chosen: "Wed 11 Nov chosen",
      chooseLabel:
        "Choose date. Showing 9 – 15 Nov, Wednesday 11 November chosen.",
    });
  });

  test("copy", () => {
    expect(dateNavCopy.backToToday).toBe("Back to today");
    expect(dateNavCopy.chooseDate).toBe("Choose date");
  });
});

describe("dateShortcuts", () => {
  test("day screens", () => {
    expect(dateShortcuts("food", "2026-12-05", today)).toEqual([
      { label: "Today", date: today, chosen: false },
      { label: "Yesterday", date: "2026-12-05", chosen: true },
      { label: "Start of this week", date: "2026-11-30", chosen: false },
    ]);
  });

  test("Week marks the chosen week", () => {
    expect(dateShortcuts("week", "2026-11-25", today)).toEqual([
      { label: "This week", date: today, chosen: false },
      { label: "Last week", date: "2026-11-29", chosen: true },
      { label: "Next week", date: "2026-12-13", chosen: false },
    ]);
  });
});

describe("calendar", () => {
  test("months", () => {
    expect(monthOf("2026-12-06")).toBe("2026-12-01");
    expect(addMonths("2026-12-06", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-31", -1)).toBe("2025-12-01");
    expect(addMonths("2026-05-15", -17)).toBe("2024-12-01");
  });

  test("paging stops at the ends of the calendar", () => {
    expect(addMonths("9999-12-31", 1)).toBeNull();
    expect(addMonths("9999-06-01", 12)).toBeNull();
    expect(addMonths("9998-12-01", 12)).toBe("9999-12-01");
    expect(addMonths("1900-01-01", -1)).toBeNull();
    expect(addMonths("1900-11-01", -12)).toBeNull();
    expect(addMonths("1901-01-01", -12)).toBe("1900-01-01");

    const last = calendarMonth("food", "9999-12-01", "9999-12-31", today);
    expect(last.title).toBe("December 9999");
    expect(last.next).toBeNull();
    expect(last.previous).toBe("9999-11-01");
    const lastDays = last.weeks.flatMap((week) => week.days);
    expect(lastDays.filter((d) => d.date).at(-1)?.date).toBe("9999-12-31");
    expect(lastDays.at(-1)).toMatchObject({ date: null, label: "" });
    expect(new Set(lastDays.map((d) => d.key)).size).toBe(lastDays.length);

    // 1 January 1900 is a Monday, so the first month starts on a full week.
    const first = calendarMonth("week", "1900-01-01", "1900-01-01", today);
    expect(first.title).toBe("January 1900");
    expect(first.previous).toBeNull();
    expect(first.weeks[0]?.monday).toBe("1900-01-01");
    expect(first.weeks[0]?.days[0]).toMatchObject({
      date: "1900-01-01",
      day: 1,
      inMonth: true,
      chosen: true,
    });
  });

  test("the card's steps stop at the ends of the calendar", () => {
    const end = dateNav("food", "9999-12-31", today);
    expect(end.next).toEqual({ date: null, label: "Next day" });
    expect(end.previous.date).toBe("9999-12-30");
    expect(dateNav("week", "9999-12-28", today).next).toEqual({
      date: null,
      label: "Next week",
    });
    const start = dateNav("body", "1900-01-01", today);
    expect(start.previous).toEqual({ date: null, label: "Previous day" });
    expect(start.next.date).toBe("1900-01-02");
    expect(dateNav("week", "1900-01-05", today).previous.date).toBeNull();
    expect(dateNav("week", "1900-01-08", today).previous.date).toBe(
      "1900-01-01",
    );
    expect(stepDay("1900-01-01", -1)).toBeNull();
    expect(stepDay("1900-01-02", -1)).toBe("1900-01-01");
    expect(stepDay("9999-12-31", 1)).toBeNull();
    expect(stepDay("9999-12-24", 7)).toBe("9999-12-31");
  });

  test("the controls take days from 1 January 1900 to 31 December 9999", () => {
    expect(firstDay).toBe("1900-01-01");
    expect(lastDay).toBe("9999-12-31");
    for (const day of ["1900-01-01", "2026-12-06", "2000-02-29", "9999-12-31"])
      expect(isChoosableDay(day)).toBe(true);
    for (const day of [
      "1899-12-31",
      "0001-01-01",
      "0099-06-15",
      "1900-02-29",
      "2026-13-01",
      "2026-1-1",
      "",
      undefined,
      20261206,
    ])
      expect(isChoosableDay(day)).toBe(false);
  });

  test("a form keeps a saved date before 1900 and takes no new one", () => {
    expect(earliestDay()).toBe("1900-01-01");
    expect(earliestDay("2026-12-06")).toBe("1900-01-01");
    expect(earliestDay("1850-05-01")).toBe("1850-05-01");
    expect(keepsToCalendar("1900-01-01")).toBe(true);
    expect(keepsToCalendar("1899-12-31")).toBe(false);
    expect(keepsToCalendar("0001-01-01")).toBe(false);
    expect(keepsToCalendar("1850-05-01", "1850-05-01")).toBe(true);
    expect(keepsToCalendar("1850-05-02", "1850-05-01")).toBe(false);
    expect(keepsToCalendar("1850-05-02", "2026-12-06")).toBe(false);
  });

  test("a month from Monday, marking today and the chosen day", () => {
    const month = calendarMonth("food", "2026-12-04", "2026-12-04", today);
    expect(month.title).toBe("December 2026");
    expect(month.previous).toBe("2026-11-01");
    expect(month.next).toBe("2027-01-01");
    expect(month.weekdays).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    expect(month.weeks.map(({ monday }) => monday)).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
    const days = month.weeks.flatMap((week) => week.days);
    expect(days[0]).toMatchObject({ date: "2026-11-30", inMonth: false });
    expect(days.find((d) => d.chosen)?.date).toBe("2026-12-04");
    expect(days.find((d) => d.today)).toMatchObject({
      date: today,
      label: "Sunday 6 December, today",
    });
    expect(month.weeks.some((week) => week.chosenWeek)).toBe(false);
  });

  test("Week shades the chosen week", () => {
    const month = calendarMonth("week", "2026-11-01", "2026-11-25", today);
    expect(
      month.weeks.filter((week) => week.chosenWeek).map((w) => w.monday),
    ).toEqual(["2026-11-23"]);
  });

  test("a month that needs six rows keeps them", () => {
    // August 2026 starts on a Saturday.
    expect(
      calendarMonth("food", "2026-08-01", today, today).weeks,
    ).toHaveLength(6);
  });

  test("the month and year jump", () => {
    const year = calendarYear(2025, "2025-03-14", today);
    expect(year.title).toBe("2025");
    expect(year.months).toHaveLength(12);
    expect(year.months[2]).toEqual({
      month: "2025-03-01",
      short: "Mar",
      label: "March 2025",
      chosen: true,
      current: false,
    });
    expect(
      calendarYear(2026, "2025-03-14", today).months.find((m) => m.current)
        ?.month,
    ).toBe("2026-12-01");
  });
});
