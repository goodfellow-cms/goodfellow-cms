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
    const later = new Date("2026-12-31T23:00:00Z");
    expect(calendarFiles(content, now, { stamp })).toEqual(calendarFiles(content, later, { stamp }));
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
    const at = (now: string, file: { slug?: string; language?: string } = {}) =>
      calendarStamp(content, source, new Date(now))?.({ collection: "events", language: "en", ...file });
    // The fair's hiding came last, at 17:00 in New York, which is 21:00 UTC.
    expect(at("2026-10-10T12:00:00Z")).toEqual(new Date("2026-09-20T21:00:00Z"));
    // Before it came due, the picnic's showing was the last.
    expect(at("2026-09-17T12:00:00Z")).toEqual(new Date("2026-09-15T12:00:00Z"));
    // Before either, the files' own time.
    expect(at("2026-09-10T12:00:00Z")).toEqual(source);
    // An event's own file changes only with its own schedule.
    expect(at("2026-10-10T12:00:00Z", { slug: "picnic" })).toEqual(new Date("2026-09-15T12:00:00Z"));
    expect(at("2026-10-10T12:00:00Z", { slug: "mass" })).toEqual(source);
    // A change to the files after the schedules is the later one.
    const later = new Date("2026-10-01T00:00:00Z");
    expect(
      calendarStamp(content, later, new Date("2026-10-10T12:00:00Z"))?.({ collection: "events", language: "en" }),
    ).toEqual(later);
    // Without the files' time, calendars are stamped when they're written.
    expect(calendarStamp(content, undefined, new Date("2026-10-10T12:00:00Z"))).toBeUndefined();
    // The stamps reach the calendars' files.
    const stamp = calendarStamp(content, source, new Date("2026-10-10T12:00:00Z"));
    const written = calendarFiles(content, new Date("2026-10-10T12:00:00Z"), { ...(stamp && { stamp }) });
    const fileAt = (path: string) => written.find((file) => file.path === path)?.content;
    expect(fileAt("/calendars/events.ics")).toContain("DTSTAMP:20260920T210000Z");
    expect(fileAt("/calendars/events/mass.ics")).toContain("DTSTAMP:20260901T083000Z");
  });

  it("stamp each calendar's files with its own events' schedules", async () => {
    const source = new Date("2026-09-01T08:30:00Z");
    const now = new Date("2026-10-10T12:00:00Z");
    const content = await loadSiteContent(
      memorySource({
        "content/site.json": { ...site, languages: [{ code: "es", name: "Español" }] },
        "content/collections/events/_collection.json": events,
        "content/collections/classes/_collection.json": { ...events, name: "Classes", path: "/classes/{slug}" },
        "content/collections/events/picnic.json": {
          version: 1,
          showFrom: "2026-09-15T08:00",
          fields: { title: "Parish picnic", when: { start: "2026-10-18" } },
        },
        "content/collections/events/picnic-es.json": {
          version: 1,
          inLanguage: "es",
          showFrom: "2026-09-25T08:00",
          fields: { title: "Picnic parroquial", when: { start: "2026-10-18" } },
        },
        "content/collections/classes/bible.json": {
          version: 1,
          fields: { title: "Bible study", when: { start: "2026-10-07T19:00", repeat: { every: "week" } } },
        },
        // Not an event, so no calendar has it, whatever its schedule says.
        "content/collections/classes/notice.json": {
          version: 1,
          showFrom: "2026-09-20T08:00",
          fields: { title: "Sign up at the office" },
        },
      }),
    );
    const stamp = calendarStamp(content, source, now);
    // Another calendar's schedule leaves this one as it was.
    expect(stamp?.({ collection: "classes", language: "en" })).toEqual(source);
    expect(stamp?.({ collection: "classes", language: "en", slug: "bible" })).toEqual(source);
    // Each language's file follows its own items.
    expect(stamp?.({ collection: "events", language: "en" })).toEqual(new Date("2026-09-15T12:00:00Z"));
    expect(stamp?.({ collection: "events", language: "es" })).toEqual(new Date("2026-09-25T12:00:00Z"));
    expect(stamp?.({ collection: "classes", language: "es" })).toEqual(source);
    // Nor does a schedule that hides an event before it's shown, which loading refuses, but a script could write.
    const never = {
      ...content,
      collections: content.collections.map((collection) => ({
        ...collection,
        entries: collection.entries.map((entry) =>
          entry.slug === "bible"
            ? { ...entry, content: { ...entry.content, showFrom: "2026-09-22T08:00", hideAfter: "2026-09-21T08:00" } }
            : entry,
        ),
      })),
    };
    expect(calendarStamp(never, source, now)?.({ collection: "classes", language: "en" })).toEqual(source);
    // A time `shownContent()` can't read counts as it reads it (long past), so the time it can read still moves it.
    const unreadable = {
      ...content,
      collections: content.collections.map((collection) => ({
        ...collection,
        entries: collection.entries.map((entry) =>
          entry.slug === "bible"
            ? { ...entry, content: { ...entry.content, showFrom: "soon", hideAfter: "2026-09-21T08:00" } }
            : entry,
        ),
      })),
    };
    expect(calendarStamp(unreadable, source, now)?.({ collection: "classes", language: "en" })).toEqual(
      new Date("2026-09-21T12:00:00Z"),
    );
    // Nor do a sourced calendar's items move any stamp, since it's stamped when it's written.
    const sourced = {
      ...content,
      collections: content.collections.map((collection) => ({ ...collection, sourced: true as const })),
    };
    expect(calendarStamp(sourced, source, now)?.({ collection: "events", language: "en" })).toEqual(source);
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
    expect(calendarStamp(pages, source, now)?.({ collection: "events", language: "en" })).toEqual(source);
  });

  it("stamp a site in one language's calendars with every item's schedule, whatever language an item says", async () => {
    const source = new Date("2026-09-01T08:30:00Z");
    const now = new Date("2026-10-10T12:00:00Z");
    const loaded = await loadSiteContent(
      memorySource({
        "content/site.json": site,
        "content/collections/events/_collection.json": events,
        "content/collections/events/fiesta.json": {
          version: 1,
          showFrom: "2026-09-25T08:00",
          fields: { title: "Fiesta", when: { start: "2026-10-18" } },
        },
      }),
    );
    // As a site keeps an item of a language it no longer has: its one calendar still shows it.
    const content = {
      ...loaded,
      collections: loaded.collections.map((collection) => ({
        ...collection,
        entries: collection.entries.map((entry) => ({ ...entry, content: { ...entry.content, inLanguage: "es" } })),
      })),
    };
    const stamp = calendarStamp(content, source, now);
    expect(stamp?.({ collection: "events", language: "en" })).toEqual(new Date("2026-09-25T12:00:00Z"));
    const written = calendarFiles(content, now, { ...(stamp && { stamp }) });
    expect(written.find((file) => file.path === "/calendars/events.ics")?.content).toContain(
      "DTSTAMP:20260925T120000Z",
    );
  });
});

describe("month pages", () => {
  it("are counted from a calendar's props", () => {
    expect(calendarMonths({ monthsBefore: 3, monthsAfter: 100 })).toEqual({ before: 3, after: 36 });
    expect(calendarMonths({})).toEqual({ before: 1, after: 12 });
  });
});
