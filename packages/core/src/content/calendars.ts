/**
 * Calendars in a site: how many months a month-at-a-time Calendar block gives
 * pages (see `withPages`), and the calendar files builds write for collections
 * of events.
 */

import { isEventLike } from "../calendar.js";
import { pageUrl } from "../head.js";
import { type CalendarEvent, calendarFile } from "../ics.js";
import { type Collection, type Entry, entryTitle, richTextToPlainText } from "./collections.js";
import {
  contentInLanguage,
  entryLanguage,
  hasLanguages,
  mainLanguage,
  settingsPrefix,
  siteLanguages,
} from "./languages.js";
import type { SiteContent } from "./load.js";
import { markdownText } from "./markdown.js";
import { scheduleInstant } from "./schedule.js";
import { isMembersCollection } from "./visibility.js";

/** Where builds put calendar files: `/calendars/<collection>.ics`, and `/calendars/<collection>/<slug>.ics` for each event. */
export const CALENDARS_DIR = "calendars";

/** The most months a calendar gives pages before or after the current one. */
export const MAX_CALENDAR_MONTHS = 36;

/**
 * The address of the calendar file of a collection's events, which visitors
 * subscribe to. In the site's other languages, it's under the language's code
 * (`prefix`, see `settingsPrefix()`), with the events in that language.
 */
export function calendarFilePath(collection: string, prefix = ""): string {
  return `${prefix}/${CALENDARS_DIR}/${collection}.ics`;
}

/** The address of one event's calendar file, for adding it to a calendar. */
export function eventFilePath(collection: string, slug: string): string {
  return `/${CALENDARS_DIR}/${collection}/${slug}.ics`;
}

/** How many months a month-at-a-time calendar shows before and after the current one. */
export interface CalendarMonths {
  before: number;
  after: number;
}

function monthCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? Math.min(value, MAX_CALENDAR_MONTHS)
    : fallback;
}

/** The months a Calendar block set to a month at a time shows, read from its props. */
export function calendarMonths(props: Record<string, unknown>): CalendarMonths {
  return { before: monthCount(props.monthsBefore, 1), after: monthCount(props.monthsAfter, 12) };
}

/** The collections that are calendars: ones whose settings name their event field. */
export function calendarCollections(content: Pick<SiteContent, "collections">): Collection[] {
  // Members' calendars are theirs: a calendar file anyone can subscribe to would publish their events.
  return content.collections.filter((collection) => collection.settings.calendar && !isMembersCollection(collection));
}

/** A field's value as a calendar's plain text: summaries lose their formatting. */
function plainValue(collection: Collection, field: string | undefined, value: unknown): string | undefined {
  if (!field || typeof value !== "string" || !value.trim()) return undefined;
  if (collection.settings.markdown?.body === field) return markdownText(value);
  const type = collection.settings.fields.find((candidate) => candidate.name === field)?.type;
  return type === "richtext" ? richTextToPlainText(value) : value.trim();
}

/** One of a collection's events, with the entry it's from. */
export interface CollectionEvent extends CalendarEvent {
  slug: string;
}

/** A calendar collection's events, for its calendar files. */
export function collectionEvents(collection: Collection, siteUrl?: string, trailingSlash = true): CollectionEvent[] {
  const calendar = collection.settings.calendar;
  if (!calendar) return [];
  const host = siteUrl ? new URL(siteUrl).hostname : "goodfellow.invalid";
  return collection.entries.flatMap((entry): CollectionEvent[] => {
    const event = entry.content.fields[calendar.when];
    if (!isEventLike(event)) return [];
    const place = plainValue(collection, calendar.place, entry.content.fields[calendar.place ?? ""]);
    const description = plainValue(collection, calendar.summary, entry.content.fields[calendar.summary ?? ""]);
    return [
      {
        slug: entry.slug,
        uid: `${collection.id}-${entry.slug}@${host}`,
        title: entryTitle(entry),
        event,
        ...(place && { place }),
        ...(description && { description }),
        ...(siteUrl && entry.path && { url: pageUrl({ trailingSlash }, siteUrl, entry.path) }),
      },
    ];
  });
}

/** A file a build writes, by its address on the site. */
export interface BuildFile {
  path: string;
  content: string;
}

/**
 * When one calendar file last changed: a collection's in a language, which
 * visitors subscribe to, or, with `slug`, one event's.
 */
export type CalendarStamp = (file: { collection: string; language: string; slug?: string }) => Date;

/**
 * The calendar files a build writes: one for each calendar collection, which
 * visitors subscribe to, and one for each of its events, which visitors add to
 * their calendars. A site in several languages has a collection's file for
 * each, with the events in that language, empty where there are none yet.
 *
 * Their events' `DTSTAMP` is `stamp`, when each file last changed
 * (`calendarStamp()`), or one time for every file, so a build of the same files
 * in the same year writes the same calendars, except for collections whose
 * items come from another system (`Collection.sourced`), which can change with
 * no change to the files, and so are stamped `now`, as every collection is
 * without a `stamp`. A calendar's `VTIMEZONE` covers the years around `now` and
 * comes from the runtime's time zone data, so it can change at New Year in UTC,
 * or with a newer Node.js.
 */
export function calendarFiles(
  content: SiteContent,
  now = new Date(),
  { stamp }: { stamp?: Date | CalendarStamp } = {},
): BuildFile[] {
  return siteLanguages(content.settings).flatMap((language) =>
    languageCalendarFiles(contentInLanguage(content, language.code), language.code, now, stamp),
  );
}

/**
 * When each of a site's calendar files last changed: `source`, when its files
 * last changed, or, where it's later, the last `showFrom` or `hideAfter` that
 * came due by `now` of an event the file has, or had: in a collection's file in
 * a language, its items in that language; in an event's file, its own. Those
 * put an event in a calendar or take it out with no change to the files, while
 * a schedule of an item that isn't an event, or that hides it before it
 * shows it, changes no calendar. Each time is read as `shownContent()` reads
 * it (`scheduleInstant()`), so the stamps follow what calendars show, and a
 * site in one language has one file for each collection, with every item, as
 * `contentInLanguage()` leaves it. Sourced collections are stamped
 * when they're written, so their items' schedules count for nothing. `content`
 * is the site as loaded, before `shownContent()`, which takes hidden items out
 * with their schedules. Without `source` it's undefined, and calendars are
 * stamped when they're written.
 */
export function calendarStamp(content: SiteContent, source: Date | undefined, now: Date): CalendarStamp | undefined {
  if (!source) return undefined;
  const { settings } = content;
  const latest = new Map<string, Date>();
  const keep = (key: string, at: Date) => {
    const before = latest.get(key);
    if (!before || at > before) latest.set(key, at);
  };
  // A site in one language shows every item in its one file, whatever language an item says it's in.
  const languageOf = hasLanguages(settings)
    ? (entry: Pick<Entry, "content">) => entryLanguage(settings, entry)
    : () => mainLanguage(settings);
  for (const collection of calendarCollections(content)) {
    const when = collection.settings.calendar?.when;
    if (collection.sourced || !when) continue;
    for (const entry of collection.entries) {
      const file = entry.content;
      if (file.notPublished || !isEventLike(file.fields[when])) continue;
      // Times as `shownContent()` reads them, one it can't read too, so the stamp follows what calendars show.
      const show = file.showFrom ? scheduleInstant(file.showFrom, settings.timeZone) : undefined;
      const hide = file.hideAfter ? scheduleInstant(file.hideAfter, settings.timeZone) : undefined;
      // Hidden before it's shown, so in no calendar at any time.
      if (show && hide && hide <= show) continue;
      for (const at of [show, hide]) {
        if (!at || at > now || at <= source) continue;
        keep(`${collection.id}\n${languageOf(entry)}`, at);
        keep(`${collection.id}/${entry.slug}`, at);
      }
    }
  }
  return ({ collection, language, slug }) =>
    latest.get(slug === undefined ? `${collection}\n${language}` : `${collection}/${slug}`) ?? source;
}

function languageCalendarFiles(
  content: SiteContent,
  language: string,
  now: Date,
  stamp: Date | CalendarStamp | undefined,
): BuildFile[] {
  const { settings } = content;
  const prefix = settingsPrefix(settings);
  return calendarCollections(content).flatMap((collection) => {
    const events = collectionEvents(collection, settings.url, settings.trailingSlash !== false);
    const name = `${collection.settings.name} – ${settings.title}`;
    const stampOf = (slug?: string): { stamp?: Date } =>
      !stamp || collection.sourced
        ? {}
        : { stamp: stamp instanceof Date ? stamp : stamp({ collection: collection.id, language, slug }) };
    const options = { timeZone: settings.timeZone, now };
    // Each language has a collection's file, empty where it has no events yet, since its pages link to it.
    return [
      {
        path: calendarFilePath(collection.id, prefix),
        content: calendarFile(events, { ...options, ...stampOf(), name }),
      },
      ...events.map(({ slug, ...event }) => ({
        path: eventFilePath(collection.id, slug),
        content: calendarFile([event], { ...options, ...stampOf(slug), name: event.title }),
      })),
    ];
  });
}
