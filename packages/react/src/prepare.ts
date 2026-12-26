import {
  applyBasePath,
  contentForPage,
  contentInLanguage,
  describesPage,
  expandSyncedBlocks,
  findEntry,
  type GoodfellowConfig,
  type HeadingDetails,
  hasLanguages,
  headingAnchors,
  languageHome,
  languageLinks,
  madeFrom,
  mainLanguage,
  markdownHeadings,
  normalizeBase,
  type Page,
  type PageHeading,
  pageCredits,
  pageDescriptions,
  pageFocus,
  pageLanguage,
  pageLinks,
  pageLinksInHtml,
  type SiteContent,
  type SiteSettings,
  type StructuredData,
  setLinkTargets,
  structuredData,
  structuredDataScript,
  todayIn,
  withBlocksData,
} from "@goodfellow-cms/core";
import type { Config, Data } from "@puckeditor/core";
// The server entry works everywhere and has no browser-only code, so Server Components can prepare pages too.
import { migrate, resolveAllData } from "@puckeditor/core/rsc";
import { applyEntry, expandEntryLoops } from "./entry.js";
import { blockHeading, blockLeadImage, blockStructuredData, createPuckConfig, mediaFieldKind } from "./puck-config.js";
import { type SiteContextValue, siteMetadata } from "./site-types.js";

/** How the page will be rendered, for renderers that don't rewrite the finished HTML. */
export type RenderOptions = Pick<SiteContextValue, "base" | "components" | "media" | "imageWidths" | "languageMap">;

/** The Puck configs a site's pages are rendered with. */
export interface PuckConfigs {
  page: Config;
  layout: Config;
  template: Config;
}

export function createPuckConfigs(config: GoodfellowConfig): PuckConfigs {
  return {
    page: createPuckConfig(config, "page"),
    layout: createPuckConfig(config, "layout"),
    template: createPuckConfig(config, "template"),
  };
}

/** Everything `<PageBody>` needs to render a page. */
export interface PreparedPage {
  site: SiteContextValue;
  /** The page, with an entry's values filled into its collection's template. */
  page: Page;
  pageConfig: Config;
  layoutConfig: Config;
  data: Data;
  header: Data;
  footer: Data;
  /** What search engines are told about the page, as JSON-LD (`structuredDataScript()`), if anything. */
  structuredData?: string;
}

/**
 * Whether a block's setting is left out where its saved props don't have it,
 * rather than given its default: `metadata: { noDefault: true }`, for a
 * setting whose absence says something, such as a Table saved before its
 * cells could be formatted, which has no `format`.
 */
function keepsMissing(field: unknown): boolean {
  return (field as { metadata?: { noDefault?: unknown } } | undefined)?.metadata?.noDefault === true;
}

type FieldLike = { type?: string; objectFields?: FieldsLike; arrayFields?: FieldsLike } | undefined;
type FieldsLike = Record<string, FieldLike>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An object's values, each changed by `change` with the field that describes it. */
function mapFields(
  value: Record<string, unknown>,
  fields: FieldsLike | undefined,
  change: (value: unknown, field: FieldLike) => unknown,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, change(item, fields?.[name])]));
}

/** A field's value with every slot in it, in objects and lists too, changed by `slot`. */
function mapSlots(value: unknown, field: FieldLike, slot: (value: unknown) => unknown): unknown {
  if (field?.type === "slot") return slot(value);
  const each = (item: unknown, inner: FieldLike) => mapSlots(item, inner, slot);
  if (field?.type === "object" && isRecord(value)) return mapFields(value, field.objectFields, each);
  if (field?.type === "array" && Array.isArray(value)) {
    return value.map((item) => (isRecord(item) ? mapFields(item, field.arrayFields, each) : item));
  }
  return value;
}

/**
 * Data with each block's default settings under its saved ones, in slots too
 * (`migrate()` has made any zones slots by then). Puck fills defaults in only
 * when the editor adds a block, so a page written by hand, by a script or
 * before a setting existed can leave some out, and every block can then count
 * on having all of them, as the content API's blocks do. A slot a default
 * holds is empty, since its blocks have no ids of their own (Puck empties a
 * missing one as it draws the page); a block the site doesn't have is left as
 * it is, for Puck to leave out.
 */
function withDefaultProps(data: Data, config: Config): Data {
  const fill = (content: unknown): unknown =>
    Array.isArray(content) ? content.map((item) => (isRecord(item) ? fillBlock(item) : item)) : [];
  const saved = (value: unknown, field: FieldLike) => mapSlots(value, field, fill);
  const fillBlock = (item: Record<string, unknown>) => {
    const component = typeof item.type === "string" ? config.components[item.type] : undefined;
    if (!component || !isRecord(item.props)) return item;
    const props = item.props;
    const fields = (component.fields ?? {}) as FieldsLike;
    const defaults = Object.entries(component.defaultProps ?? {})
      .filter(([name]) => !Object.hasOwn(props, name) && !keepsMissing(fields[name]))
      .map(([name, value]) => [name, mapSlots(value, fields[name], () => [])]);
    return {
      ...item,
      props: { ...Object.fromEntries(defaults), ...mapFields(props, fields, saved) },
    };
  };
  const rootFields = (config.root?.fields ?? {}) as FieldsLike;
  const root = data.root as { props?: unknown };
  return {
    ...data,
    root: isRecord(root?.props) ? { ...root, props: mapFields(root.props, rootFields, saved) } : data.root,
    content: fill(data.content) as Data["content"],
    ...(data.zones && {
      zones: Object.fromEntries(Object.entries(data.zones).map(([zone, items]) => [zone, fill(items)])),
    }),
  } as Data;
}

/**
 * Brings stored Puck data up to date with the installed Puck version, fills
 * in blocks' default settings, then runs every block's `resolveData`, so
 * blocks can fetch or compute content at build time.
 */
async function prepareData(data: unknown, config: Config, site: SiteContextValue): Promise<Data> {
  const stored = data as Data;
  // Puck's DropZone-to-slot migration needs the config and logs on every call, so only run it on data that has zones.
  const migrated = migrate(stored, stored.zones && Object.keys(stored.zones).length > 0 ? config : undefined);
  return resolveAllData(expandEntryLoops(withDefaultProps(migrated, config), config, site), config, siteMetadata(site));
}

/** The entry a page shows, if it's an entry's page. */
function pageEntry(content: SiteContent, page: Page) {
  if (!page.entry) return undefined;
  const found = findEntry(content, page.entry.collection, page.entry.slug);
  if (!found) throw new Error(`${page.file} isn't an entry in the "${page.entry.collection}" collection.`);
  return found;
}

/**
 * The page with an entry's values filled into its collection's template, such
 * as its title for the browser tab. Other pages are returned as they are.
 */
export function applyPageEntry(configs: PuckConfigs, content: SiteContent, page: Page): Page {
  const found = pageEntry(content, page);
  if (!found) return page;
  const data = applyEntry(
    migrate(page.content.data as Data),
    configs.template,
    found.collection,
    found.entry,
    content.settings.language,
    content.settings.timeZone,
    content.collections,
  );
  return { ...page, content: { ...page.content, data: data as Page["content"]["data"] } };
}

/** Everything `<PageHeader>` and `<PageFooter>` need to render the site's header and footer. */
export interface PreparedLayout {
  /** The site, without a current page: a layout is shared by every page. */
  site: SiteContextValue;
  layoutConfig: Config;
  header: Data;
  footer: Data;
}

/** Every string in `value`, given to `rewrite`. */
function eachString(value: unknown, rewrite: (text: string) => string): unknown {
  if (typeof value === "string") return rewrite(value);
  if (Array.isArray(value)) return value.map((item) => eachString(item, rewrite));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, eachString(item, rewrite)]));
  }
  return value;
}

/**
 * What rich text needs once resolved: links to the site's pages at their canonical addresses, as `<SiteLink>` writes
 * them (`pageLinksInHtml()`), the base path, which rich text renders as HTML rather than through `<SiteLink>`, and
 * where links open (`setLinkTargets()`). HTML a block made as it prepared the page stays marked as its own
 * (`madeFrom()`).
 */
function rebaser(options: RenderOptions, settings: SiteSettings) {
  const base = normalizeBase(options.base);
  const trailingSlash = settings.trailingSlash !== false;
  const targets = { newTab: settings.externalLinksInNewTab === true, siteUrl: settings.url };
  const rewrite = (text: string): string => {
    let html = text.includes("<a") ? pageLinksInHtml(text, trailingSlash) : text;
    if (base !== "/" && html.includes('="/')) html = applyBasePath(html, base);
    if (html.includes("<a ")) html = setLinkTargets(html, targets);
    return madeFrom(text, html);
  };
  return <T>(value: T): T => eachString(value, rewrite) as T;
}

/**
 * Gets the site's header and footer ready to render for a layout shared by
 * every page, such as a Next.js layout, in one of the site's languages (the
 * main one unless given). They're given no current page (`path` is empty), so
 * blocks that highlight it, such as Menu, leave that to the browser.
 */
export async function prepareLayout(
  configs: PuckConfigs,
  loaded: SiteContent,
  options: RenderOptions = {},
  language = mainLanguage(loaded.settings),
): Promise<PreparedLayout> {
  const content = contentInLanguage(loaded, language);
  const home = hasLanguages(loaded.settings) ? languageHome(loaded, language) : undefined;
  const site: SiteContextValue = {
    settings: content.settings,
    menus: content.menus,
    path: "",
    collections: content.collections,
    pages: pageLinks(content),
    ...(home && { home }),
    ...(content.mediaStorage && { mediaStorage: content.mediaStorage.url }),
    ...options,
  };
  const [header, footer] = await Promise.all([
    prepareData(expandSyncedBlocks(content.header.data, content, language), configs.layout, site),
    prepareData(expandSyncedBlocks(content.footer.data, content, language), configs.layout, site),
  ]);
  const rebase = rebaser(options, content.settings);
  const descriptions = pageDescriptions(content, [header, footer], content.settings.language);
  const focus = pageFocus(content, [header, footer]);
  return {
    site: {
      ...site,
      ...(Object.keys(descriptions).length > 0 && { descriptions }),
      ...(Object.keys(focus).length > 0 && { focus }),
    },
    layoutConfig: configs.layout,
    header: rebase(header),
    footer: rebase(footer),
  };
}

/**
 * A page's headings, in the order they're shown: each block marked with
 * `withHeading()`, with a link name of its own, unique on the page and
 * beside the names in `taken`, such as an item's Markdown headings' ids.
 */
export function pageHeadings(data: Data, config: Config, taken: Iterable<string> = []): PageHeading[] {
  const found: Array<{ block: string } & HeadingDetails> = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    const { type, props } = value as { type?: unknown; props?: unknown };
    if (typeof type === "string" && props && typeof props === "object") {
      const component = config.components[type];
      const describe = component && blockHeading(component);
      const id = (props as { id?: unknown }).id;
      const details = describe?.(props as Record<string, unknown>);
      if (details?.text.trim() && typeof id === "string") found.push({ block: id, ...details });
    }
    for (const item of Object.values(value)) visit(item);
  };
  visit(data.content);
  visit(data.zones);
  return headingAnchors(found, taken);
}

/** How many characters of a page's words, and how many of its blocks, can come before a picture at its top. */
const LEAD_TEXT = 600;
const LEAD_BLOCKS = 12;

/** Pictures smaller than this are icons and faces beside words, not what a page's visitors wait for. */
const LEAD_WIDTH = 300;

/** How many characters of formatted text show on the page, without its HTML's tags. */
function shownLength(text: string): number {
  let length = 0;
  let inTag = false;
  for (const char of text) {
    if (char === "<") inTag = true;
    else if (char === ">") inTag = false;
    else if (!inTag) length += 1;
  }
  return length;
}

/**
 * The address of the picture at the top of the page: the first its content
 * shows, unless so much comes before it that it's likely below the screen.
 * `SiteImage` loads it at once and ahead of others, since the picture there
 * is usually what's largest on the screen, and loads the rest as they come
 * near it. The blocks say which pictures they show: their image fields, in
 * order, or `withLeadImage()`.
 */
export function leadImage(data: Data, config: Config, site: SiteContextValue): string | undefined {
  let words = 0;
  let blocks = 0;
  /** Off while a block that says which picture it shows is read, for its words and what's in its slots. */
  let ownPictures = true;
  /** Whether a picture here could be the one: not after a screenful of words, nor known to be small. */
  const leads = (address: string) => {
    if (!address || words > LEAD_TEXT) return false;
    const size = site.media && Object.hasOwn(site.media, address) ? site.media[address] : undefined;
    return !size || size.width >= LEAD_WIDTH;
  };
  /** The first picture in a value, or what `undefined` says there's none; slots come after the block's own. */
  const visitField = (value: unknown, field: FieldLike, slots: unknown[]): string | undefined => {
    if (field?.type === "slot") {
      slots.push(value);
    } else if (typeof value === "string") {
      const kind = mediaFieldKind(field as { metadata?: unknown } | undefined);
      // A field for any file can hold a picture too, but only the block knows whether it shows it or links to it.
      // Nor is its address, or a video's, words the page shows.
      if (kind) return kind === "image" && ownPictures && leads(value) ? value : undefined;
      if (field?.type === "richtext") words += shownLength(value);
      else if (field?.type === "text" || field?.type === "textarea") words += value.length;
    } else if (Array.isArray(value)) {
      for (const item of value) {
        const found = isRecord(item) ? visitFields(item, field?.arrayFields, slots) : undefined;
        if (found) return found;
      }
    } else if (isRecord(value)) {
      return visitFields(value, field?.objectFields, slots);
    }
    return undefined;
  };
  const visitFields = (value: Record<string, unknown>, fields: FieldsLike | undefined, slots: unknown[]) => {
    for (const [name, field] of Object.entries(fields ?? {})) {
      const found = visitField(value[name], field, slots);
      if (found) return found;
    }
    return undefined;
  };
  const visitBlocks = (content: unknown): string | undefined => {
    for (const block of Array.isArray(content) ? content : []) {
      if (!isRecord(block) || !isRecord(block.props)) continue;
      const component = typeof block.type === "string" ? config.components[block.type] : undefined;
      if (!component) continue;
      blocks += 1;
      if (words > LEAD_TEXT || blocks > LEAD_BLOCKS) return undefined;
      const slots: unknown[] = [];
      const describe = blockLeadImage(component);
      const shown = describe?.(block.props, site);
      // Before the block's own words, which are often the picture's description, count against it.
      if (typeof shown === "string" && leads(shown)) return shown;
      ownPictures = !describe;
      const own = visitFields(block.props, component.fields as FieldsLike | undefined, slots);
      if (own) return own;
      if (shown && typeof shown !== "string") words += shown.text.length;
      for (const slot of slots) {
        const inside = visitBlocks(slot);
        if (inside) return inside;
      }
    }
    return undefined;
  };
  return visitBlocks(data.content);
}

/** What the blocks in prepared data tell search engines (`withStructuredData()`), in the order they're shown. */
function blocksData(data: Data, config: Config): StructuredData[] {
  const found: StructuredData[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    const { type, props } = value as { type?: unknown; props?: unknown };
    if (typeof type === "string" && props && typeof props === "object") {
      const component = config.components[type];
      const describe = component && blockStructuredData(component);
      const item = describe?.(props as Record<string, unknown>);
      if (item) found.push(item);
    }
    for (const item of Object.values(value)) visit(item);
  };
  visit(data.content);
  visit(data.zones);
  return found;
}

/**
 * Gets a page ready to render: fills in an entry's values, and resolves the
 * page, header, and footer, in the page's language (`contentForPage()`). With a
 * `base`, rich text's links and images get it too. Takes the site as loaded.
 */
export async function preparePage(
  configs: PuckConfigs,
  loaded: SiteContent,
  page: Page,
  options: RenderOptions = {},
): Promise<PreparedPage> {
  const content = contentForPage(loaded, page);
  const { settings } = content;
  const found = pageEntry(content, page);
  const languages = languageLinks(loaded, page);
  const site: SiteContextValue = {
    settings,
    menus: content.menus,
    path: page.path,
    collections: content.collections,
    pages: pageLinks(content),
    ...(found && { collection: found.collection, entry: found.entry }),
    ...(page.view && { view: page.view }),
    ...(languages.length > 0 && { languages, home: languageHome(loaded, pageLanguage(loaded, page)) }),
    ...(content.mediaStorage && { mediaStorage: content.mediaStorage.url }),
    ...options,
  };
  // An entry's page is its collection's template, with the entry's values filled in. Synced blocks go in
  // first, in the page's language, so placeholders in them are filled in too.
  const pageConfig = found ? configs.template : configs.page;
  const language = settings.language;
  const synced = {
    ...page,
    content: { ...page.content, data: expandSyncedBlocks(page.content.data, content, language) },
  };
  const applied = applyPageEntry(configs, content, synced);

  const [data, header, footer] = await Promise.all([
    prepareData(applied.content.data, pageConfig, site),
    prepareData(expandSyncedBlocks(content.header.data, content, language), configs.layout, site),
    prepareData(expandSyncedBlocks(content.footer.data, content, language), configs.layout, site),
  ]);
  const rebase = rebaser(options, content.settings);
  // The credits of the photos the page shows, which their licenses ask for.
  const credits = pageCredits(content, [data, header, footer]);
  // What the images it shows look like, for those whose blocks leave it empty.
  const descriptions = pageDescriptions(content, [data, header, footer], settings.language);
  const focus = pageFocus(content, [data, header, footer]);
  // The picture at the top, which browsers load first.
  const lead = leadImage(data, pageConfig, site);
  // Its headings' link names, beside those of an item's Markdown headings, which its text already has.
  const body = found?.collection.settings.markdown?.body;
  const markdown = body ? found?.entry.content.fields[body] : undefined;
  const headings = pageHeadings(
    data,
    pageConfig,
    typeof markdown === "string" ? markdownHeadings(markdown).map((heading) => heading.id) : [],
  );
  // What the page's own blocks tell search engines, such as an FAQ's questions, joins the page's.
  const structured = structuredDataScript(
    withBlocksData(
      structuredData(loaded, page, todayIn(settings.timeZone)),
      describesPage(loaded, page) ? blocksData(data, pageConfig) : [],
    ),
  );
  return {
    site: {
      ...site,
      ...(credits.length > 0 && { credits }),
      ...(Object.keys(descriptions).length > 0 && { descriptions }),
      ...(Object.keys(focus).length > 0 && { focus }),
      ...(headings.length > 0 && { headings }),
      ...(lead && { leadImage: lead }),
    },
    page: applied,
    pageConfig,
    layoutConfig: configs.layout,
    data: rebase(data),
    header: rebase(header),
    footer: rebase(footer),
    ...(structured && { structuredData: structured }),
  };
}
