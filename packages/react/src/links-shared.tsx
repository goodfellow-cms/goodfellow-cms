import { imageSrcSet, isExternalLink, isScriptUrl, NEW_TAB, pageLink, withBase } from "@goodfellow-cms/core";
import type { SiteContextValue, SiteImageProps, SiteLinkProps } from "./site-types.js";

/** What `record` holds for `key` itself, never what every object has by inheritance, such as `constructor`. */
function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Whether a link goes to one of the site's own pages, rather than a file, another site, or a new tab. */
function isPageLink({ href, target, download }: SiteLinkProps): boolean {
  return (
    href.startsWith("/") &&
    !href.startsWith("//") &&
    !href.startsWith("/media/") &&
    (target === undefined || target === "_self") &&
    download === undefined
  );
}

/** Builds `SiteLink` and `SiteImage` on a `useSite()`: the browser's, or the Server Components' version. */
export function createSiteLinks(useSite: () => SiteContextValue) {
  /**
   * A link. Use it in blocks instead of `<a>`, so links follow the site's base
   * path, and links to the site's own pages use the renderer's link component,
   * such as Next.js's `next/link`. Links to other sites open in a new tab if
   * the site's settings say so, unless the link says where it opens itself.
   * An address that could run code (`javascript:`, `data:` and the like, which
   * `isScriptUrl()` finds) leaves the link's words without one. Links to the
   * site's own pages point at their canonical address, with or without a `/`
   * at the end as the build says (`pageLink()`), so following one needs no
   * redirect.
   */
  function SiteLink(given: SiteLinkProps) {
    const { base, components, settings } = useSite();
    if (isScriptUrl(given.href)) {
      const { href: _href, ...rest } = given;
      return <a {...rest} />;
    }
    const href = pageLink(given.href, settings?.trailingSlash !== false);
    const newTab = settings?.externalLinksInNewTab && given.target === undefined && isExternalLink(href, settings.url);
    const props = newTab ? { ...given, href, ...NEW_TAB } : { ...given, href };
    const Link = components?.Link;
    if (Link && isPageLink(props)) return <Link {...props} />;
    return <a {...props} href={withBase(props.href, base)} />;
  }

  /**
   * An image. Use it in blocks instead of `<img>`, so images follow the site's
   * base path, and the site's own images use the renderer's image component,
   * such as Next.js's `next/image`, with their size filled in. Where the build
   * makes smaller copies of the media library's photos (`imageWidths`), it
   * lists them in `srcset` instead, in both renderers alike: give it `sizes`
   * where the image is narrower than the page. Any other image the build knows
   * the size of, such as an SVG logo, gets its `width` and `height` too.
   */
  function SiteImage(given: SiteImageProps) {
    const { base, components, media, imageWidths, descriptions, focus } = useSite();
    // An empty description takes the media library's, unless the image is only there to look nice.
    const hidden = given["aria-hidden"] === true || given["aria-hidden"] === "true" || given.role === "presentation";
    const described = given.alt === "" && !hidden ? own(descriptions, given.src) : undefined;
    // Its focal point stays in view wherever it's cut to fit, unless the block places it itself.
    const position = own(focus, given.src);
    const placed = position && !given.style?.objectPosition ? { ...given.style, objectPosition: position } : undefined;
    const props =
      described || placed
        ? { ...given, ...(described && { alt: described }), ...(placed && { style: placed }) }
        : given;
    const size = own(media, props.src);
    const src = withBase(props.src, base);
    const srcSet = imageWidths && imageSrcSet(props.src, size, imageWidths);
    if (srcSet && size) {
      const candidates = srcSet
        .split(", ")
        .map((candidate) => withBase(candidate, base))
        .join(", ");
      return (
        // biome-ignore lint/a11y/useAltText: the alt text is in props, which TypeScript requires
        <img width={size.width} height={size.height} {...props} src={src} srcSet={candidates} />
      );
    }
    const Image = components?.Image;
    if (Image && size) {
      const { width: _width, height: _height, ...rest } = props;
      return <Image {...rest} src={src} width={size.width} height={size.height} />;
    }
    // Its size, where the build knows it, so the browser keeps its space before it loads.
    // biome-ignore lint/a11y/useAltText: the alt text is in props, which TypeScript requires
    return <img width={size?.width} height={size?.height} {...props} src={src} />;
  }

  return { SiteLink, SiteImage };
}
