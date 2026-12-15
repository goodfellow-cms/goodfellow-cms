import {
  isAddedPage,
  isMembersCollection,
  isScriptUrl,
  mainLanguage,
  neverIndexed,
  type PageCredit,
  pathLanguage,
  skipLinkDefault,
  VISIBILITY_PROP,
} from "@goodfellow-cms/core";
import type { Config, Data, Metadata } from "@puckeditor/core";
import type { ComponentType, ReactNode } from "react";
import { ConsentNotice } from "./consent-shared.js";
import { cx } from "./cx.js";
import { type SiteContextValue, siteMetadata } from "./site-types.js";

export interface PageBodyProps {
  site: SiteContextValue;
  pageConfig: Config;
  layoutConfig: Config;
  page: Data;
  header: Data;
  footer: Data;
  /** What search engines are told about the page, as JSON-LD (`PreparedPage.structuredData`). */
  structuredData?: string;
}

export interface PageHeaderProps {
  site: SiteContextValue;
  layoutConfig: Config;
  /** The header's (or footer's) Puck data. */
  data: Data;
}

export interface PageContentProps {
  site: SiteContextValue;
  pageConfig: Config;
  page: Data;
  /** What search engines are told about the page, as JSON-LD (`PreparedPage.structuredData`). */
  structuredData?: string;
}

/** Where the skip link goes: the page's own content, past the site's header. */
export const MAIN_ID = "gf-main";

/**
 * The skip link's words: the site's own in the page's language (Site Settings,
 * and each language's in Languages), else `skipLinkDefault()`'s in it.
 */
export function skipLinkWords(site: Pick<SiteContextValue, "settings" | "path">): string {
  const language = skipLinkLanguage(site);
  const { settings } = site;
  const own = language === mainLanguage(settings) ? settings.skipLink : settings.translations?.[language]?.skipLink;
  return own?.trim() || skipLinkDefault(language);
}

/**
 * The language of a page's skip link: its address's, or for a layout shared
 * by every page, which has no address, the language it's shown in.
 */
export function skipLinkLanguage(site: Pick<SiteContextValue, "settings" | "path">): string {
  return site.path ? pathLanguage(site.settings, site.path) : site.settings.language;
}

/**
 * The first link on a page with a site header, hidden until it has the
 * keyboard's focus, which takes keyboard and screen reader users past the
 * header's menu to the page's content.
 */
function SkipLink({ site }: { site: SiteContextValue }) {
  return (
    <a href={`#${MAIN_ID}`} className="gf-skip-link">
      {skipLinkWords(site)}
    </a>
  );
}

/** A link out of the site, from a photo's credit, which opens in a new tab if the site's links to other sites do. */
function CreditLink({
  href,
  newTab,
  rel,
  children,
}: {
  href?: string;
  newTab: boolean;
  rel?: string;
  children: string;
}) {
  // Whatever the credits file says, an address that would run code is never a link.
  if (!href || isScriptUrl(href)) return <>{children}</>;
  return (
    <a
      href={href}
      rel={[rel, newTab && "noopener"].filter(Boolean).join(" ") || undefined}
      {...(newTab && { target: "_blank" })}
    >
      {children}
    </a>
  );
}

/**
 * The credits of the photos on a page, as their licenses ask: each photo's
 * title linking to where it came from, who made it, and its license. Search
 * leaves them out, since they're about the photos rather than the page.
 */
function PhotoCredits({ credits, newTab }: { credits: PageCredit[]; newTab: boolean }) {
  return (
    // Not an <aside>, which can't be inside <main>.
    <div className="gf-credits" data-pagefind-ignore="">
      <ul>
        {credits.map((credit) => (
          <li key={credit.url}>
            <CreditLink href={credit.sourceUrl} newTab={newTab}>
              {credit.title || credit.source || credit.url}
            </CreditLink>
            {credit.creator && (
              <>
                {" · "}
                <CreditLink href={credit.creatorUrl} newTab={newTab}>
                  {credit.creator}
                </CreditLink>
              </>
            )}
            {credit.source && credit.title ? ` · ${credit.source} · ` : " · "}
            <CreditLink href={credit.licenseUrl} newTab={newTab} rel="license">
              {credit.license}
            </CreditLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Renderers {
  /** Puck's `Render`, which also gets the site the data belongs to. */
  Render: ComponentType<{ config: Config; data: Data; metadata?: Metadata; site: SiteContextValue }>;
  SiteProvider: ComponentType<{ value: SiteContextValue; children: ReactNode }>;
}

/**
 * Builds the components that render pages from Puck's renderer and a site
 * provider: the browser's, or the Server Components' versions.
 */
export function createPageBody({ Render, SiteProvider }: Renderers) {
  // Separate, rather than one component around the page, so a layout can put the page between them.
  /** The site's header, for layouts shared by every page, such as Next.js's. */
  function PageHeader({ site, layoutConfig, data }: PageHeaderProps) {
    if (data.content.length === 0) return null;
    return (
      <SiteProvider value={site}>
        <SkipLink site={site} />
        <header className="gf-header">
          <Render config={layoutConfig} data={data} metadata={siteMetadata(site)} site={site} />
        </header>
      </SiteProvider>
    );
  }

  /** The site's footer, for layouts shared by every page. */
  function PageFooter({ site, layoutConfig, data }: PageHeaderProps) {
    // The consent notice comes with the footer, in its language, since both renderers show the footer once a page.
    const notice = <ConsentNotice site={site} />;
    if (data.content.length === 0) return notice;
    return (
      <>
        <SiteProvider value={site}>
          <footer className="gf-footer">
            <Render config={layoutConfig} data={data} metadata={siteMetadata(site)} site={site} />
          </footer>
        </SiteProvider>
        {notice}
      </>
    );
  }

  /** A page's own content, without the site's header and footer. */
  function PageContent({ site, pageConfig, page, structuredData }: PageContentProps) {
    const metadata = siteMetadata(site);
    const rootProps = page.root.props as Record<string, unknown> | undefined;
    const rootClassName = rootProps?.className;
    // Left out of the site's search: "Page not found", pages blocks add, pages whose settings say so (`noSearch`),
    // which an item's page takes from its collection's template, and members' pages, whose words anyone could
    // otherwise read in the index.
    const searched =
      !neverIndexed(site.path ?? "") &&
      !isAddedPage(site) &&
      rootProps?.noSearch !== true &&
      rootProps?.[VISIBILITY_PROP] !== "members" &&
      !(site.collection && isMembersCollection(site.collection));
    return (
      <SiteProvider value={site}>
        {/* Search indexes only pages' own content, not their header and footer. */}
        <main
          id={MAIN_ID}
          // The skip link moves the keyboard's focus here, which only an element that can take it keeps.
          tabIndex={-1}
          className={cx("gf-main", typeof rootClassName === "string" && rootClassName)}
          data-pagefind-body={searched ? "" : undefined}
        >
          <Render config={pageConfig} data={page} metadata={metadata} site={site} />
          {site.credits && site.credits.length > 0 && (
            <PhotoCredits credits={site.credits} newTab={site.settings.externalLinksInNewTab === true} />
          )}
          {structuredData && (
            // biome-ignore lint/security/noDangerouslySetInnerHtml: structuredDataScript escapes "<", so nothing can end the script
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData }} />
          )}
        </main>
      </SiteProvider>
    );
  }

  /** A page's visible content: the site header, the page itself, and the site footer. */
  function PageBody({ site, pageConfig, layoutConfig, page, header, footer, structuredData }: PageBodyProps) {
    return (
      <>
        <PageHeader site={site} layoutConfig={layoutConfig} data={header} />
        <PageContent site={site} pageConfig={pageConfig} page={page} structuredData={structuredData} />
        <PageFooter site={site} layoutConfig={layoutConfig} data={footer} />
      </>
    );
  }

  return { PageBody, PageHeader, PageContent, PageFooter };
}
