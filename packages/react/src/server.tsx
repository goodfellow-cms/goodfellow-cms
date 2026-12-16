import {
  absoluteUrl,
  blockScriptsFor,
  colorSchemeMeta,
  colorSchemeScript,
  consentScript,
  contentForPage,
  customFontPreloads,
  feedLinks,
  fontPreloads,
  type GoodfellowConfig,
  googleFontsUrl,
  heldCode,
  heldStats,
  neverIndexed,
  type Page,
  pageHead,
  robotsContent,
  type SiteContent,
  themeToCss,
} from "@goodfellow-cms/core";
import { fontStandIns, readStylesheet } from "@goodfellow-cms/core/node";
import { prerender } from "react-dom/static";
import { browserSite } from "./browser-site.js";
import { BodyCode, HeadCode, StatsCode } from "./custom-code.js";
import { fillSlots } from "./island.js";
import { ISLAND_TAG, SITE_DATA_ID } from "./island-shared.js";
import { PageBody } from "./page-body.js";
import { createPuckConfigs, preparePage, type RenderOptions } from "./prepare.js";

export interface PageAssets {
  /** Stylesheet URLs, in order. */
  stylesheets?: string[];
  /** Module script URLs, in order. */
  scripts?: string[];
  /** What pages with Client Components load to run them in the browser. Pages without any load nothing. */
  islands?: IslandAssets;
  /** The page is for `goodfellow dev`, which never counts visits, so trying the site doesn't. */
  development?: boolean;
  /**
   * The path the site is served from, for addresses in the theme's CSS (the
   * site's own fonts), which `applyBasePath()` doesn't rewrite.
   */
  base?: string;
  /** Where the site is on disk, so the site's own fonts can be measured for their stand-ins. */
  root?: string;
  /** Parallel Markdown version of the page (such as `/docs/quickstart.md`), advertised via `<link rel="alternate" type="text/markdown">`. */
  markdownUrl?: string;
  /** Site-wide `/llms.txt` file, advertised invisibly in `<head>` for AI agents. */
  llmsUrl?: string;
}

export interface IslandAssets {
  /** The module script that finds the page's islands and runs them. */
  script: string;
  /** Modules the script imports, to fetch at the same time. */
  preload?: string[];
  /** The path the site is served from, for `useSite().base` in the browser, when the HTML is rewritten afterwards. */
  base?: string;
}

function escapeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** The site data and scripts a page with islands needs, for the end of its body. */
function islandScripts(site: object, islands: IslandAssets): string {
  // JSON with "<" escaped can't close the script element.
  const data = JSON.stringify({ ...site, ...(islands.base && { base: islands.base }) }).replace(/</g, "\\u003c");
  return [
    `<script type="application/json" id="${SITE_DATA_ID}">${data}</script>`,
    ...(islands.preload ?? []).map((href) => `<link rel="modulepreload" href="${escapeAttribute(href)}"/>`),
    `<script type="module" src="${escapeAttribute(islands.script)}"></script>`,
  ].join("");
}

function toAbsolute(siteUrl: string | undefined, url: string | undefined): string | undefined {
  if (!url || !siteUrl || !url.startsWith("/") || url.startsWith("//")) return url;
  return absoluteUrl(siteUrl, url);
}

/**
 * Creates a function that renders pages of a site to complete HTML documents.
 * Rendering waits for everything (including components that load lazily), so the
 * output is final static HTML. Only pages whose blocks use Client Components
 * load JavaScript, given `assets.islands`, to run those components.
 */
export function createPageRenderer(config: GoodfellowConfig) {
  const configs = createPuckConfigs(config);

  return async function renderPage(
    content: SiteContent,
    page: Page,
    assets: PageAssets = {},
    options: RenderOptions = {},
  ): Promise<string> {
    const prepared = await preparePage(configs, content, page, options);
    page = prepared.page;
    // The site in the page's language: its title, menus, and feeds.
    const shown = contentForPage(content, page);
    const { settings } = shown;

    const head = pageHead(content, page);
    const fontsUrl = googleFontsUrl(settings.theme);
    const [fontFiles, standIns] = await Promise.all([
      fontPreloads(settings.theme, readStylesheet),
      fontStandIns(settings.theme, { ...(assets.root && { root: assets.root }) }),
    ]);
    const ownFontFiles = customFontPreloads(settings.theme);
    const colorScheme = colorSchemeMeta(settings.theme);
    const schemeScript = colorSchemeScript(settings.theme);
    const consent = settings.consent !== undefined;
    const socialImage = toAbsolute(settings.url, head.socialImage);
    // The picture's size, where it's the media library's, so the first preview of a link shows it.
    const socialSize = head.socialImage ? options.media?.[head.socialImage] : undefined;

    const document = (
      <html lang={head.language}>
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          {colorScheme && <meta name="color-scheme" content={colorScheme} />}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Goodfellow's own script, which puts back the visitor's light or dark choice */}
          {schemeScript && <script dangerouslySetInnerHTML={{ __html: schemeScript }} />}
          <title>{head.title}</title>
          {head.description && <meta name="description" content={head.description} />}
          <meta name="robots" content={robotsContent(head)} />
          {head.canonicalUrl && <link rel="canonical" href={head.canonicalUrl} />}
          {head.alternates?.map((alternate) => (
            <link key={alternate.language} rel="alternate" hrefLang={alternate.language} href={alternate.href} />
          ))}
          {head.favicon && <link rel="icon" href={head.favicon} />}
          <meta property="og:type" content={head.type} />
          <meta property="og:site_name" content={head.siteName} />
          <meta property="og:locale" content={head.locale} />
          <meta property="og:title" content={head.title} />
          {head.description && <meta property="og:description" content={head.description} />}
          {head.canonicalUrl && <meta property="og:url" content={head.canonicalUrl} />}
          {socialImage && <meta property="og:image" content={socialImage} />}
          {socialImage && socialSize && <meta property="og:image:width" content={String(socialSize.width)} />}
          {socialImage && socialSize && <meta property="og:image:height" content={String(socialSize.height)} />}
          {socialImage && head.socialImageAlt && <meta property="og:image:alt" content={head.socialImageAlt} />}
          {head.publishedTime && <meta property="article:published_time" content={head.publishedTime} />}
          {head.modifiedTime && <meta property="article:modified_time" content={head.modifiedTime} />}
          <meta name="twitter:card" content={head.card} />
          {feedLinks(shown).map((feed) => (
            <link key={feed.href} rel="alternate" type="application/rss+xml" title={feed.title} href={feed.href} />
          ))}
          {assets.markdownUrl && <link rel="alternate" type="text/markdown" href={assets.markdownUrl} />}
          {!head.noIndex && assets.llmsUrl && (
            <link rel="alternate" type="text/plain" title="llms.txt" href={assets.llmsUrl} />
          )}
          {fontsUrl && (
            <>
              {fontFiles.map((href) => (
                <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
              ))}
              <link rel="stylesheet" href={fontsUrl} />
            </>
          )}
          {ownFontFiles.map((href) => (
            <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
          ))}
          {assets.stylesheets?.map((href) => (
            <link key={href} rel="stylesheet" href={href} />
          ))}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: themeToCss escapes its output */}
          <style dangerouslySetInnerHTML={{ __html: themeToCss(settings.theme, standIns, { base: assets.base }) }} />
          <HeadCode code={content.code?.head} held={heldCode(settings.consent, "head")} siteUrl={settings.url} />
          {!assets.development && !neverIndexed(page.path) && (
            <StatsCode stats={settings.stats} held={heldStats(settings.consent, settings.stats)} />
          )}
        </head>
        <body>
          <PageBody
            site={prepared.site}
            pageConfig={prepared.pageConfig}
            layoutConfig={prepared.layoutConfig}
            page={prepared.data}
            header={prepared.header}
            footer={prepared.footer}
            {...(prepared.structuredData && { structuredData: prepared.structuredData })}
          />
          <BodyCode code={content.code?.body} held={heldCode(settings.consent, "body")} />
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Goodfellow's own script, which asks visitors before loading other sites' content */}
          {consent && <script dangerouslySetInnerHTML={{ __html: consentScript() }} />}
          {assets.scripts?.map((src) => (
            <script key={src} type="module" src={src} />
          ))}
        </body>
      </html>
    );

    const { prelude } = await prerender(document, { progressiveChunkSize: WHOLE_PAGE });
    // React writes the doctype itself when the root element is <html>.
    let html = fillSlots(await new Response(prelude).text());
    // What the built-in blocks on the page need in the browser (copying code, the Dark mode switch, search),
    // each a small script of its own, so a page with only built-in blocks loads no React.
    const scripts = blockScriptsFor(html);
    if (scripts.length > 0) {
      const end = html.lastIndexOf("</body>");
      html = `${html.slice(0, end)}${scripts.map((script) => `<script>${script}</script>`).join("")}${html.slice(end)}`;
    }
    if (assets.islands && html.includes(`<${ISLAND_TAG} `)) {
      const end = html.lastIndexOf("</body>");
      // As Next.js gives Client Components the site: without members-only collections, which every page would carry.
      html = `${html.slice(0, end)}${islandScripts(browserSite(prepared.site), assets.islands)}${html.slice(end)}`;
    }
    return html;
  };
}

export type PageRenderer = ReturnType<typeof createPageRenderer>;

/**
 * React moves what a Suspense boundary shows to the end of a long page, for a
 * script to put back, so a page streams sooner. Built pages aren't streamed,
 * and visitors without JavaScript, search engines, and the site checks would
 * find that content hidden outside `<main>`, so every page is written whole.
 */
const WHOLE_PAGE = Number.MAX_SAFE_INTEGER;

export { contentApi, prepareContentApi } from "./content-api.js";
