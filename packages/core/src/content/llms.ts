/**
 * Writes `/llms.txt` as llmstxt.org describes: the site's title, description,
 * and links to its public pages and collection items, grouped by collection.
 * Pages hidden from search engines (`noIndex`), "Page not found", members-only
 * pages, and block-added pagination views are left out.
 */
import { pageHead, pageUrl } from "../head.js";
import { type Collection, type Entry, formatFieldValue } from "./collections.js";
import { entryDetails } from "./entry-details.js";
import { itemTitleIn } from "./item-links.js";
import { contentForPage } from "./languages.js";
import { findEntry, type Page, type SiteContent } from "./load.js";
import { isMembersOnly } from "./visibility.js";

/** `{title}`, `{event-date}`: a field's name in braces, as `applyEntry()` fills it. */
const PLACEHOLDER = /\{([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\}/g;

function cleanLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function escapeLinkLabel(label: string): string {
  return cleanLine(label).replace(/[\\[\]]/g, "\\$&");
}

function escapeLinkDestination(href: string): string {
  return href.replace(/[()<>\\\s]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

function resolveEntryText(text: string, collection: Collection, entry: Entry, content: SiteContent): string {
  const fields = new Map(collection.settings.fields.map((field) => [field.name, field]));
  const itemTitle = itemTitleIn(content.collections);
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const field = fields.get(name);
    if (!field) return whole;
    return formatFieldValue(field, entry.content.fields[name], content.settings.language, content.settings.timeZone, {
      itemTitle,
    });
  });
}

function pageTitle(page: Page, fallback: string): string {
  const own = page.content.data.root.props?.title;
  return typeof own === "string" && own.trim() ? cleanLine(own) : cleanLine(fallback);
}

/**
 * The site's `/llms.txt` content, or `undefined` when the site has no address
 * or asks search engines to leave the whole site out (`noIndex`).
 */
export function llmsTxt(content: SiteContent, pages: readonly Page[]): string | undefined {
  const { settings } = content;
  const siteUrl = settings.url;
  if (!siteUrl || settings.noIndex === true) return undefined;

  const listed = pages.filter((page) => {
    if (page.view && page.view.path !== page.path) return false;
    if (isMembersOnly(page, content.collections)) return false;
    return !pageHead(content, page).noIndex;
  });
  if (listed.length === 0) return undefined;

  const siteDescription = cleanLine(settings.description);
  const standalone: string[] = [];
  const byCollection = new Map<string, { name: string; lines: string[] }>();

  for (const page of listed) {
    const href = escapeLinkDestination(pageUrl(settings, siteUrl, page.path));
    const head = pageHead(content, page);
    // A page with no description of its own gets the site's, in the page's language, which isn't worth repeating.
    const shown = contentForPage(content, page);
    const shownSiteDescription = shown.settings.description;
    if (!page.entry) {
      const label = escapeLinkLabel(pageTitle(page, page.path === "/" ? settings.title : page.path));
      const desc = cleanLine(head.description);
      const note = desc && desc !== cleanLine(shownSiteDescription) ? `: ${desc}` : "";
      standalone.push(`- [${label}](${href})${note}`);
      continue;
    }
    const found = findEntry(content, page.entry.collection, page.entry.slug);
    if (!found) continue;
    const details = entryDetails(found.collection, found.entry);
    const label = escapeLinkLabel(details.title || page.entry.slug);
    const fallbackDesc =
      head.description !== shownSiteDescription
        ? resolveEntryText(head.description, found.collection, found.entry, shown)
        : "";
    const desc = cleanLine(details.summary ?? fallbackDesc);
    const note = desc ? `: ${desc}` : "";
    let group = byCollection.get(found.collection.id);
    if (!group) {
      group = { name: cleanLine(found.collection.settings.name) || found.collection.id, lines: [] };
      byCollection.set(found.collection.id, group);
    }
    group.lines.push(`- [${label}](${href})${note}`);
  }

  const lines: string[] = [`# ${cleanLine(settings.title)}`, ""];
  if (siteDescription) lines.push(`> ${siteDescription}`, "");
  if (standalone.length > 0) lines.push("## Pages", "", ...standalone, "");
  for (const group of byCollection.values()) {
    if (group.lines.length > 0) lines.push(`## ${group.name}`, "", ...group.lines, "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
