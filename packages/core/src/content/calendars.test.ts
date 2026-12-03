import { describe, expect, it } from "vitest";
import { calendarFiles, calendarMonths, calendarStamp } from "./calendars.js";
import { ContentError } from "./errors.js";
import { type ContentSource, loadSiteContent } from "./load.js";

function memorySource(files: Record<string, unknown>): ContentSource {
  const text = Object.fromEntries(
    Object.entries(files).map(([path, value]) => [path, typeof value === "string" ? value : JSON.stringify(value)]),
  );
  return {
    read: async (path) => text[path],
    list: async (dir) => Object.keys(text).filter((path) => path.startsWith(`${dir}/`)),
  };
}

const events = {
  version: 1,
  name: "Events",
  entryName: "Event",
  path: "/events/{slug}",
  fields: [
    { name: "title", label: "Title", type: "text" },
    { name: "when", label: "Date and time", type: "event" },
    { name: "place", label: "Place", type: "text" },
    { name: "summary", label: "Summary", type: "textarea" },
  ],
  calendar: { when: "when", place: "place", summary: "summary" },
};

const site = {
  version: 1,
  title: "St. Joseph",
  url: "https://parish.example.org",
  timeZone: "America/New_York",
};

describe("calendar collections", () => {
  it("check that entries' events and the calendar's fields fit", async () => {
    const error = await loadSiteContent(
      memorySource({
        "content/collections/events/_collection.json": { ...events, calendar: { when: "place" } },
        "content/collections/talks/_collection.json": { ...events, calendar: undefined },
        "content/collections/talks/late.json": { version: 1, fields: { title: "Late", when: { start: "tomorrow" } } },
      }),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ContentError);
    const messages = (error as ContentError).problems.map((problem) => `${problem.file}: ${problem.message}`);
    expect(messages).toContainEqual(expect.stringMatching(/events\/_collection\.json: calendar\.when must be one of/));
    expect(messages).toContainEqual(expect.stringMatching(/talks\/late\.json: .*when must start on a date/));
  });

  it("are written as calendar files, one for subscribing and one for each event", async () => {
    const content = await loadSiteContent(
      memorySource({
        "content/site.json": site,
        "content/collections/events/_collection.json": events,
        "content/collections/events/mass.json": {
          version: 1,
          fields: {
            title: "Sunday Mass",
            when: { start: "2026-10-04T09:00", repeat: { every: "week" } },
            place: "Church",
            summary: "Every Sunday.",
          },
        },
        "content/collections/events/unscheduled.json": { version: 1, fields: { title: "Some day" } },
      }),
    );
    const files = calendarFiles(content, new Date("2026-10-10T12:00:00Z"));
    expect(files.map((file) => file.path)).toEqual(["/calendars/events.ics", "/calendars/events/mass.ics"]);
    const feed = files[0]?.content ?? "";
    expect(feed).toContain("X-WR-CALNAME:Events – St. Joseph");
    expect(feed).toContain("UID:events-mass@parish.example.org");
    expect(feed).toContain("URL:https://parish.example.org/events/mass");
    expect(feed).toContain("LOCATION:Church");
    expect(feed).toContain("DESCRIPTION:Every Sunday.");
    expect(files[1]?.content).toContain("X-WR-CALNAME:Sunday Mass");
  });

  it("stamp events with when the site last changed, unless their items come from another system", async () => {
    const content = await loadSiteContent(
      memorySource({
        "content/site.json": site,
        "content/collections/events/_collection.json": events,
        "content/collections/events/mass.json": {
          version: 1,
          fields: { title: "Sunday Mass", when: { start: "2026-10-04T09:00" } },
        },
      }),
    );
    const now = new Date("2026-10-10T12:00:00Z");
    const stamp = new Date("2026-09-01T08:30:00Z");
    // Building the same files at another time writes the same calendars.
    for (const file of calendarFiles(content, now, { stamp })) {
      expect(file.content).toContain("DTSTAMP:20260901T083000Z");
      expect(file.content).not.toContain("DTSTAMP:20261010T120000Z");
    }
    expect(calendarFiles(content, now, { stamp })).toEqual(calendarFiles(content, new Date(), { stamp }));
    // A source's items can change with no change to the files, so they're stamped when they're written.
    const sourced = {
      ...content,
      collections: content.collections.map((collection) => ({ ...collection, sourced: true as const })),
    };
    for (const file of calendarFiles(sourced, now, { stamp })) {
      expect(file.content).toContain("DTSTAMP:20261010T120000Z");
    }
    // Without a stamp, events are stamped when they're written, as before.
    expect(calendarFiles(content, now)[0]?.content).toContain("DTSTAMP:20261010T120000Z");
  });

  it("stamp events with when a calendar's items were last shown or hidden by their schedules, where that's later", async () => {
    const files = {
      "content/site.json": site,
      "content/collections/events/_collection.json": events,
      "content/collections/events/mass.json": {
        version: 1,
        fields: { title: "Sunday Mass", when: { start: "2026-10-04T09:00" } },
      },
      // Shown from September 15 at 8:00 in New York, after the files last changed.
      "content/collections/events/picnic.json": {
        version: 1,
        showFrom: "2026-09-15T08:00",
        fields: { title: "Parish picnic", when: { start: "2026-10-18" } },
      },
      // Hidden after September 20, and so not in the calendar at all by now.
      "content/collections/events/fair.json": {
        version: 1,
        hideAfter: "2026-09-20T17:00",
        fields: { title: "Fall fair", when: { start: "2026-09-19" } },
      },
      // Shown later than now, so it says nothing about the calendar yet.
      "content/collections/events/advent.json": {
        version: 1,
        showFrom: "2026-11-01T00:00",
        fields: { title: "Advent retreat", when: { start: "2026-12-05" } },
      },
    };
    const content = await loadSiteContent(memorySource(files));
    const source = new Date("2026-09-01T08:30:00Z");
    // The fair's hiding came last, at 17:00 in New York, which is 21:00 UTC.
    expect(calendarStamp(content, source, new Date("2026-10-10T12:00:00Z"))).toEqual(new Date("2026-09-20T21:00:00Z"));
    // Before it came due, the picnic's showing was the last.
    expect(calendarStamp(content, source, new Date("2026-09-17T12:00:00Z"))).toEqual(new Date("2026-09-15T12:00:00Z"));
    // Before either, the files' own time.
    expect(calendarStamp(content, source, new Date("2026-09-10T12:00:00Z"))).toEqual(source);
    // A change to the files after the schedules is the later one.
    const later = new Date("2026-10-01T00:00:00Z");
    expect(calendarStamp(content, later, new Date("2026-10-10T12:00:00Z"))).toEqual(later);
    // Without the files' time, calendars are stamped when they're written.
    expect(calendarStamp(content, undefined, new Date("2026-10-10T12:00:00Z"))).toBeUndefined();
    // Schedules of what isn't a calendar's never move it.
    const pages = await loadSiteContent(
      memorySource({
        "content/site.json": site,
        "content/collections/events/_collection.json": events,
        "content/pages/index.json": {
          version: 1,
          showFrom: "2026-09-15T08:00",
          data: { root: { props: {} }, content: [] },
        },
      }),
    );
    expect(calendarStamp(pages, source, new Date("2026-10-10T12:00:00Z"))).toEqual(source);
    // Nor do a sourced calendar's, which is stamped when it's written and can change with no change to the files.
    const sourced = {
      ...content,
      collections: content.collections.map((collection) => ({ ...collection, sourced: true as const })),
    };
    expect(calendarStamp(sourced, source, new Date("2026-10-10T12:00:00Z"))).toEqual(source);
  });
});

describe("month pages", () => {
  it("are counted from a calendar's props", () => {
    expect(calendarMonths({ monthsBefore: 3, monthsAfter: 100 })).toEqual({ before: 3, after: 36 });
    expect(calendarMonths({})).toEqual({ before: 1, after: 12 });
  });
});
