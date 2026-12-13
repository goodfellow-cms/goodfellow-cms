import { entryTitle, pageUrl, structuredDataScript } from "@goodfellow-cms/core";
import { useSite } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";

const REPOSITORY = "https://github.com/goodfellow-cms/goodfellow-cms";

/**
 * Tells search engines and AI tools about a documentation page, as schema.org's
 * `TechArticle`, from the current entry and site settings. Renders nothing
 * visible: it's structured data only, for the docs collection template.
 */
function DocsArticleView() {
  const { settings, entry, path } = useSite();
  if (!settings.url || !entry) return null;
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
