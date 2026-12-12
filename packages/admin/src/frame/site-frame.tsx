import { cx, richTextTransforms, type SiteContextValue, siteMetadata } from "@goodfellow-cms/react";
import { type Config, type Data, Render } from "@puckeditor/core";
import { type ReactNode, useMemo } from "react";
import { useResolvedData } from "./resolved-data.js";

/** The site's header and footer, read-only, around a page's content, the way the live site shows them. */
export function SiteFrame({
  layoutConfig,
  header,
  footer,
  site,
  className,
  children,
}: {
  layoutConfig: Config;
  header: Data;
  footer: Data;
  site: SiteContextValue;
  className?: string;
  children: ReactNode;
}) {
  const metadata = useMemo(() => siteMetadata(site), [site]);
  // Blocks such as Code render only what their resolveData made, as on the built site.
  const shownHeader = useResolvedData(header, layoutConfig, metadata);
  const shownFooter = useResolvedData(footer, layoutConfig, metadata);
  return (
    <>
      {header.content.length > 0 && (
        <header className="gf-header" inert>
          <Render config={layoutConfig} data={shownHeader} metadata={metadata} fieldTransforms={richTextTransforms} />
        </header>
      )}
      <main className={cx("gf-main", className)}>{children}</main>
      {footer.content.length > 0 && (
        <footer className="gf-footer" inert>
          <Render config={layoutConfig} data={shownFooter} metadata={metadata} fieldTransforms={richTextTransforms} />
        </footer>
      )}
    </>
  );
}
