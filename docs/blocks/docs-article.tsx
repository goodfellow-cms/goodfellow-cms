import { entryTitle, getPageHead, isMembersOnly, type Page, pageUrl, structuredDataScript } from "@goodfellow-cms/core";
import { type SiteContextValue, useSite } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";

const REPOSITORY = "https://github.com/goodfellow-cms/goodfellow-cms";

/**
 * Whether search engines are told about the entry's page, as `describesPage()`
 * decides for the page's own structured data: the site has an address, and the
 * page isn't hidden from them (`noIndex`), for members only, or one a block
 * added. An entry's page is its collection's template, and the site is already
 * in the page's language, so the page is rebuilt from what `useSite()` has.
 */
function describesEntryPage({ settings, path, collection, collections, entry, view }: SiteContextValue): boolean {
  if (!settings.url || !collection || !entry) return false;
  if (view && view.path !== path) return false;
  const page: Page = {
    path,
    file: entry.file,
    content: { version: 1, data: collection.settings.template },
    entry: { collection: collection.id, slug: entry.slug },
  };
  return !getPageHead(settings, page).noIndex && !isMembersOnly(page, collections);
}

/**
 * Tells search engines and AI tools about a documentation page, as schema.org's
 * `TechArticle`, from the current entry and site settings. Renders nothing
 * visible: it's structured data only, for the docs collection template.
 */
function DocsArticleView() {
  const site = useSite();
  const { settings, entry, path } = site;
  if (!settings.url || !entry || !describesEntryPage(site)) return null;
  const headline = entryTitle(entry);
  if (!headline) return null;
  const description =
    typeof entry.content.fields.description === "string" ? entry.content.fields.description.trim() : "";
  const url = pageUrl(settings, settings.url, path);
  const homeUrl = `${settings.url.replace(/\/$/, "")}/`;
  const logo = settings.logo?.src ? new URL(settings.logo.src.replace(/^\//, ""), homeUrl).href : undefined;
  const script = structuredDataScript([
    {
      "@type": "TechArticle",
      headline,
      ...(description && { description }),
      url,
      mainEntityOfPage: url,
      inLanguage: settings.language,
      about: {
        "@type": "SoftwareApplication",
        name: settings.title,
        alternateName: "Goodfellow",
        url: homeUrl,
        sameAs: [REPOSITORY, "https://www.npmjs.com/org/goodfellow-cms"],
      },
      publisher: {
        "@type": "Organization",
        name: settings.title,
        url: homeUrl,
        ...(logo && { logo }),
      },
    },
  ]);
  return script ? (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: structuredDataScript() escapes `<`, so nothing can end the script
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: script }} />
  ) : null;
}

export const DocsArticle: ComponentConfig = {
  label: "Documentation article details for search engines",
  fields: {},
  render: () => <DocsArticleView />,
};
