import { describe, expect, it, vi } from "vitest";
import { repeatRule } from "./calendar.js";
import { calendarFile, readCalendar } from "./ics.js";

const now = new Date("2026-10-10T12:00:00Z");

/** A calendar file's lines, unfolded. */
function lines(text: string): string[] {
  return text.replace(/\r\n /g, "").split("\r\n");
}

describe("writing calendar files", () => {
  it("gives a calendar with no events yet a component, as RFC 5545 asks, which reads back as empty", () => {
    for (const timeZone of ["Europe/Madrid", undefined]) {
      const text = calendarFile([], { name: "Eventos", timeZone, now });
      const all = lines(text);
      expect(all).toContain("BEGIN:VTIMEZONE");
      expect(all).toContain(`TZID:${timeZone ?? "UTC"}`);
      expect(all).not.toContain("BEGIN:VEVENT");
      expect(readCalendar(text, { timeZone: "UTC", from: "2026-10-10", to: "2027-10-10" })).toEqual([]);
    }
  });

  it("looks for a time zone's clock changes once, however many calendars need them", () => {
    const event = { uid: "a", title: "A", event: { start: "2026-10-04T09:00" } };
    // A zone and years no other test here uses, so nothing has looked for them yet.
    const options = { name: "A", timeZone: "Australia/Hobart", now: new Date("2031-05-01T00:00:00Z") };
    const read = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    try {
      const first = calendarFile([event], options);
      const looked = read.mock.calls.length;
      expect(looked).toBeGreaterThan(1000);
      expect(calendarFile([event], options)).toBe(first);
      expect(read.mock.calls.length - looked).toBeLessThan(100);
      // Another zone's are its own.
      expect(calendarFile([event], { ...options, timeZone: "Europe/Madrid" })).toContain("TZOFFSETTO:+0200");
      expect(first).toContain("TZOFFSETTO:+1100");
    } finally {
      read.mockRestore();
    }
  });

  it("stamps events with the time it's given, else when it's written", () => {
    const event = { uid: "a", title: "A", event: { start: "2026-10-04T09:00" } };
    const stamp = new Date("2026-09-01T08:30:00Z");
    expect(lines(calendarFile([event], { name: "A", now, stamp }))).toContain("DTSTAMP:20260901T083000Z");
    expect(lines(calendarFile([event], { name: "A", now }))).toContain("DTSTAMP:20261010T120000Z");
  });

  it("writes events with their repeats, skipped dates, and time zone", () => {
    const text = calendarFile(
      [
        {
          uid: "events-mass@parish.example.org",
          title: "Sunday Mass, with music; all welcome",
          event: {
            start: "2026-10-04T09:00",
            end: "2026-10-04T10:00",
            repeat: { every: "week", days: ["su"], skip: ["2026-12-27"], until: "2027-06-27" },
          },
          place: "Church",
          url: "https://parish.example.org/events/mass",
        },
        {
          uid: "events-fair@parish.example.org",
          title: "Fall fair",
          event: { start: "2026-10-17", end: "2026-10-18" },
        },
      ],
      { name: "Events", timeZone: "America/New_York", now },
    );
    expect(text.endsWith("\r\n")).toBe(true);
    const all = lines(text);
    expect(all).toContain("X-WR-TIMEZONE:America/New_York");
    expect(all).toContain("DTSTART;TZID=America/New_York:20261004T090000");
    expect(all).toContain("DTEND;TZID=America/New_York:20261004T100000");
    expect(all).toContain("RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20270628T035900Z");
    expect(all).toContain("EXDATE;TZID=America/New_York:20261227T090000");
    expect(all).toContain("SUMMARY:Sunday Mass\\, with music\\; all welcome");
    // An all-day event's end is the day after its last day.
    expect(all).toContain("DTSTART;VALUE=DATE:20261017");
    expect(all).toContain("DTEND;VALUE=DATE:20261019");
    expect(all).toContain("DTSTAMP:20261010T120000Z");
    // New York's clocks change on the second Sunday of March and the first Sunday of November.
    expect(all).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU");
    expect(all).toContain("RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU");
    expect(all).toContain("TZOFFSETTO:-0400");
    for (const line of text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("writes repeats as calendar rules", () => {
    expect(repeatRule({ start: "2026-10-13T19:00", repeat: { every: "month", on: "weekday", interval: 2 } })).toBe(
      "FREQ=MONTHLY;INTERVAL=2;BYDAY=2TU",
    );
    expect(repeatRule({ start: "2026-10-30", repeat: { every: "month", on: "last", until: "2027-03-31" } })).toBe(
      "FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20270331",
    );
    expect(repeatRule({ start: "2026-10-30" })).toBeUndefined();
  });

  it("writes times as they are without a time zone, and zones without changes plainly", () => {
    const floating = lines(
      calendarFile([{ uid: "a", title: "A", event: { start: "2026-10-04T09:00" } }], { name: "A" }),
    );
    expect(floating).toContain("DTSTART:20261004T090000");
    expect(floating.some((line) => line.startsWith("BEGIN:VTIMEZONE"))).toBe(false);
    const tokyo = lines(
      calendarFile([{ uid: "a", title: "A", event: { start: "2026-10-04T09:00" } }], {
        name: "A",
        timeZone: "Asia/Tokyo",
        now,
      }),
    );
    expect(tokyo).toContain("TZOFFSETTO:+0900");
    expect(tokyo.filter((line) => line.startsWith("BEGIN:STANDARD"))).toHaveLength(1);
  });

  it("never lets text start a line of its own", () => {
    const text = calendarFile(
      [{ uid: "a", title: "A\rBEGIN:VEVENT", place: "B\r\nX:Y", event: { start: "2026-10-04" } }],
      { name: "N\rBEGIN:VTODO" },
    );
    expect(text).not.toMatch(/\r(?!\n)/);
    expect(lines(text)).toContain("X-WR-CALNAME:N\\nBEGIN:VTODO");
    expect(lines(text)).toContain("SUMMARY:A\\nBEGIN:VEVENT");
    expect(lines(text)).toContain("LOCATION:B\\nX:Y");
  });
});

describe("reading calendar files", () => {
  const window = { from: "2026-10-01", to: "2026-12-31" };

  it("stops reading a file's repeats once it has read enough, keeping the cheapest to follow and the earliest", () => {
    const event = (uid: string, start: string, summary: string, rule?: string) =>
      [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        "DTSTAMP:20261001T000000Z",
        `DTSTART:${start}`,
        ...(rule ? [`RRULE:${rule}`] : []),
        `SUMMARY:${summary}`,
        "END:VEVENT",
      ].join("\r\n");
    const events = [
      // Every minute from before the dates shown, more than one event's repeats are followed for.
      ...Array.from({ length: 10 }, (_, index) =>
        event(`before-${index}`, "20260901T000000Z", "Before", "FREQ=MINUTELY"),
      ),
      ...Array.from({ length: 20 }, (_, index) =>
        event(`often-${index}`, "20261001T000000Z", "Often", "FREQ=MINUTELY"),
      ),
      event("early", "20261001T000000Z", "Early service"),
      event("prayer", "20261001T060000Z", "Morning prayer", "FREQ=DAILY"),
    ];
    const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR", ""].join("\r\n");
    const found = readCalendar(text, { ...window, timeZone: "UTC" });
    expect(found).toHaveLength(10_000);
    expect(found[0]).toMatchObject({ start: "2026-10-01T00:00" });
    expect(found.find(({ title }) => title === "Early service")).toBeDefined();
    expect(found.find(({ title }) => title === "Morning prayer")).toMatchObject({ start: "2026-10-01T06:00" });
  }, 120_000);

  it("shares the limit on repeats among a file's calendars, events that don't repeat first in all of them", () => {
    const event = (uid: string, start: string, summary: string, rule?: string) =>
      [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        "DTSTAMP:20261001T000000Z",
        `DTSTART:${start}`,
        ...(rule ? [`RRULE:${rule}`] : []),
        `SUMMARY:${summary}`,
        "END:VEVENT",
      ].join("\r\n");
    const calendar = (...events: string[]) =>
      ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR"].join("\r\n");
    const text = `${[
      calendar(
        ...Array.from({ length: 10 }, (_, index) =>
          event(`before-${index}`, "20260901T000000Z", "Before", "FREQ=MINUTELY"),
        ),
      ),
      calendar(event("harvest", "20261004T100000Z", "Harvest festival")),
    ].join("\r\n")}\r\n`;
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.find(({ title }) => title === "Harvest festival")).toMatchObject({ start: "2026-10-04T10:00" });
  }, 120_000);

  it("follows an event with listed dates or a short count before long-running rules once repeats run short", () => {
    const event = (uid: string, start: string, summary: string, ...extra: string[]) =>
      [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        "DTSTAMP:20261001T000000Z",
        `DTSTART:${start}`,
        ...extra,
        `SUMMARY:${summary}`,
        "END:VEVENT",
      ].join("\r\n");
    const events = [
      // Every day since 2020, about 2,500 repeats each and more than the file's limit in all.
      ...Array.from({ length: 100 }, (_, index) =>
        event(`daily-${index}`, "20200101T080000Z", "Daily", "RRULE:FREQ=DAILY"),
      ),
      event("listed", "20200101T090000Z", "Listed visit", "RDATE:20261007T090000Z"),
      event("short", "20261005T180000Z", "Short series", "RRULE:FREQ=MINUTELY;COUNT=3"),
    ];
    const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR", ""].join("\r\n");
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.find(({ title }) => title === "Listed visit")).toMatchObject({ start: "2026-10-07T09:00" });
    expect(found.filter(({ title }) => title === "Short series")).toHaveLength(3);
  }, 120_000);

  it("reads a file with more events than a function call can take as arguments", () => {
    const events = Array.from(
      { length: 150_000 },
      (_, index) => `BEGIN:VEVENT\r\nUID:e${index}\r\nDTSTART:20261007T090000Z\r\nSUMMARY:Visit\r\nEND:VEVENT`,
    );
    const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR", ""].join("\r\n");
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]).toMatchObject({ title: "Visit", start: "2026-10-07T09:00" });
  }, 60_000);

  it.each([
    ["an end", ["DTEND:20261006T100000Z"]],
    ["no times", []],
  ])("leaves out an occurrence that a change with %s and no start of its own cancels", (_, times) => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:a",
      "DTSTART:20261005T090000Z",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Standup",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:a",
      "RECURRENCE-ID:20261006T090000Z",
      ...times,
      "STATUS:CANCELLED",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.map(({ start }) => start)).toEqual(["2026-10-05T09:00", "2026-10-07T09:00"]);
  });

  it("keeps an occurrence whose change has a start that can't be read", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:a",
      "DTSTART:20261005T090000Z",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Standup",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:a",
      "RECURRENCE-ID:20261006T090000Z",
      "DTSTART:garbage",
      "SUMMARY:Moved",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.map(({ start, title }) => `${start} ${title}`)).toEqual([
      "2026-10-05T09:00 Standup",
      "2026-10-06T09:00 Standup",
      "2026-10-07T09:00 Standup",
    ]);
  });

  it("changes an occurrence only in the event with its UID", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:a",
      "DTSTART:20261005T090000Z",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Standup",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:b",
      "DTSTART:20261005T090000Z",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Gym",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:a",
      "RECURRENCE-ID:20261006T090000Z",
      "DTSTART:20261006T100000Z",
      "SUMMARY:Standup moved",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const found = readCalendar(text, { from: "2026-10-01", to: "2026-10-31", timeZone: "UTC" });
    expect(found.filter(({ title }) => title === "Gym").map(({ start }) => start)).toEqual([
      "2026-10-05T09:00",
      "2026-10-06T09:00",
      "2026-10-07T09:00",
    ]);
    expect(found.filter(({ title }) => title === "Standup moved")).toEqual([
      expect.objectContaining({ start: "2026-10-06T10:00" }),
    ]);
  });

  it("leaves out an event whose UID can't be read, and keeps the rest of its file", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID;VALUE=DATE-TIME:garbage",
      "DTSTAMP:20261001T000000Z",
      "DTSTART:20261005T180000Z",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "SUMMARY:Unreadable",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:choir",
      "DTSTAMP:20261001T000000Z",
      "DTSTART:20261006T190000Z",
      "SUMMARY:Choir",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    expect(readCalendar(text, { ...window, timeZone: "UTC" }).map(({ title }) => title)).toEqual(["Choir"]);
  });

  it("reads changed occurrences whose event the file leaves out, even ones that repeat", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:choir",
      "DTSTAMP:20261001T000000Z",
      "RECURRENCE-ID:20261005T180000Z",
      "DTSTART:20261005T190000Z",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "SUMMARY:Choir",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:choir",
      "DTSTAMP:20261001T000000Z",
      "RECURRENCE-ID:20261012T190000Z",
      "DTSTART:20261012T200000Z",
      "SUMMARY:Choir, later",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    expect(readCalendar(text, { ...window, timeZone: "UTC" }).map(({ start, title }) => [start, title])).toEqual([
      ["2026-10-05T19:00", "Choir"],
      ["2026-10-12T19:00", "Choir"],
      ["2026-10-12T20:00", "Choir, later"],
      ["2026-10-19T19:00", "Choir"],
    ]);
  });

  it("reads back what it writes", () => {
    const text = calendarFile(
      [
        {
          uid: "mass",
          title: "Sunday Mass",
          event: {
            start: "2026-10-04T09:00",
            end: "2026-10-04T10:00",
            repeat: { every: "week", skip: ["2026-10-11"], until: "2026-10-25" },
          },
          place: "Church",
        },
      ],
      { name: "Events", timeZone: "America/New_York", now },
    );
    const read = readCalendar(text, { ...window, timeZone: "America/New_York" });
    expect(read.map((item) => item.start)).toEqual(["2026-10-04T09:00", "2026-10-18T09:00", "2026-10-25T09:00"]);
    expect(read[0]).toMatchObject({ title: "Sunday Mass", place: "Church", end: "2026-10-04T10:00", allDay: false });
    // The same events seen from London.
    expect(readCalendar(text, { ...window, timeZone: "Europe/London" })[0]?.start).toBe("2026-10-04T14:00");
  });

  it("moves events into the site's time zone, keeping their local time across daylight saving changes", () => {
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:choir",
      "DTSTART;TZID=Europe/Berlin:20261020T193000",
      "DTEND;TZID=Europe/Berlin:20261020T210000",
      "RRULE:FREQ=WEEKLY;COUNT=3",
      "SUMMARY:Choir practice",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:utc",
      "DTSTART:20261105T150000Z",
      "SUMMARY:Webinar",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const read = readCalendar(feed, { ...window, timeZone: "America/New_York" });
    expect(read.map((item) => `${item.title} ${item.start}`)).toEqual([
      // Berlin's clocks change a week before New York's.
      "Choir practice 2026-10-20T13:30",
      "Choir practice 2026-10-27T14:30",
      "Choir practice 2026-11-03T13:30",
      "Webinar 2026-11-05T10:00",
    ]);
  });

  it("follows skipped dates, changed and cancelled occurrences, and multi-day events", () => {
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:group",
      "DTSTART;TZID=America/New_York:20261001T180000",
      "RRULE:FREQ=WEEKLY",
      "EXDATE;TZID=America/New_York:20261008T180000",
      "SUMMARY:Youth group",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:group",
      "RECURRENCE-ID;TZID=America/New_York:20261015T180000",
      "DTSTART;TZID=America/New_York:20261015T190000",
      "SUMMARY:Youth group (later this week)",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:retreat",
      "DTSTART;VALUE=DATE:20261023",
      "DTEND;VALUE=DATE:20261026",
      "SUMMARY:Retreat\\, with a talk",
      "LOCATION:Hill House",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:off",
      "STATUS:CANCELLED",
      "DTSTART:20261020T150000Z",
      "SUMMARY:Cancelled",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const read = readCalendar(feed, { from: "2026-10-01", to: "2026-10-25", timeZone: "America/New_York" });
    expect(read.map((item) => `${item.start} ${item.title}`)).toEqual([
      "2026-10-01T18:00 Youth group",
      "2026-10-15T19:00 Youth group (later this week)",
      "2026-10-22T18:00 Youth group",
      "2026-10-23 Retreat, with a talk",
    ]);
    expect(read[3]).toMatchObject({ end: "2026-10-25", allDay: true, place: "Hill House" });
  });

  it("uses a feed's own time zone definitions for names it doesn't know", () => {
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VTIMEZONE",
      "TZID:Eastern Standard Time",
      "BEGIN:STANDARD",
      "DTSTART:16010101T020000",
      "TZOFFSETFROM:-0400",
      "TZOFFSETTO:-0500",
      "RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11",
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      "DTSTART:16010101T020000",
      "TZOFFSETFROM:-0500",
      "TZOFFSETTO:-0400",
      "RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:summer",
      "DTSTART;TZID=Eastern Standard Time:20261010T090000",
      "SUMMARY:Summer time",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:winter",
      "DTSTART;TZID=Eastern Standard Time:20261210T090000",
      "SUMMARY:Winter time",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const read = readCalendar(feed, { ...window, timeZone: "UTC" });
    expect(read.map((item) => item.start)).toEqual(["2026-10-10T13:00", "2026-12-10T14:00"]);
  });

  it("follows rules the site's own events don't have", () => {
    const feed = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:council",
      "DTSTART;TZID=America/New_York:20261005T190000",
      "DURATION:PT90M",
      "RRULE:FREQ=MONTHLY;BYDAY=1MO,3MO;COUNT=4",
      "RDATE;TZID=America/New_York:20261028T190000",
      "SUMMARY:Parish council",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:birthday",
      "DTSTART;VALUE=DATE:20240229",
      "RRULE:FREQ=YEARLY",
      "SUMMARY:Leap-day birthday",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const read = readCalendar(feed, { from: "2026-10-01", to: "2028-12-31", timeZone: "America/New_York" });
    expect(read.filter((item) => item.uid === "council").map((item) => `${item.start} ${item.end}`)).toEqual([
      "2026-10-05T19:00 2026-10-05T20:30",
      "2026-10-19T19:00 2026-10-19T20:30",
      "2026-10-28T19:00 2026-10-28T20:30",
      "2026-11-02T19:00 2026-11-02T20:30",
      "2026-11-16T19:00 2026-11-16T20:30",
    ]);
    // February 29 only in leap years, as other calendars show it.
    expect(read.filter((item) => item.uid === "birthday").map((item) => item.start)).toEqual(["2028-02-29"]);
  });

  it("leaves out what it can't read", () => {
    expect(readCalendar("not a calendar", window)).toEqual([]);
    const feed = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:soon\nEND:VEVENT\nEND:VCALENDAR";
    expect(readCalendar(feed, window)).toEqual([]);
  });
});
