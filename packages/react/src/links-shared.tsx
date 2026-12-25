import {
  type ImageSize,
  imageSrcSet,
  isExternalLink,
  isScriptUrl,
  NEW_TAB,
  pageLink,
  withBase,
} from "@goodfellow-cms/core";
import type { SiteContextValue, SiteImageProps, SiteLinkProps } from "./site-types.js";

/** What `record` holds for `key` itself, never what every object has by inheritance, such as `constructor`. */
function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * How wide an image is shown, where a block that knows says so exactly: one length, such as `8rem`, or `max()` of
 * several, for one that's cut to fill a shape taller than its own, and so is wider than its place on the page.
 */
const EXACT_WIDTH = /^([\d.]+(px|rem)|max\([^;]+\))$/;

/**
 * An image's props with how it loads. The picture at the top of the page
 * (`leadImage`) loads at once and ahead of others, even where its block asks
 * for `loading="lazy"`, since a block can't know where on the page it is. A
 * lazy one takes its width from the page as it's laid out where the browser
 * can (`sizes="auto"`), and from the block's `sizes`, or the whole window's
 * width, elsewhere; `size` is given only where there are copies to choose
 * from. Browsers lay out an `auto` image as if they didn't know its size, so
 * its own is given in its style, and nothing moves.
 */
function loadingProps(props: SiteImageProps, leads: boolean, size?: ImageSize): SiteImageProps {
  if (leads) return { ...props, loading: undefined, fetchPriority: "high" };
  if (!size || props.loading !== "lazy" || EXACT_WIDTH.test(props.sizes ?? "")) return props;
  return {
    ...props,
    sizes: `auto, ${props.sizes ?? "100vw"}`,
    style: { ...props.style, containIntrinsicSize: `${size.width}px ${size.height}px` },
  };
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
   * where the image is narrower than the page, and `loading="lazy"` unless
   * it's always at the top, which it leaves out itself for the picture that
   * is (`loadingProps()`). Any other image the build knows
   * the size of, such as an SVG logo, gets its `width` and `height` too.
   */
  function SiteImage(given: SiteImageProps) {
    const { base, components, media, imageWidths, descriptions, focus, leadImage } = useSite();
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
    // Where a block sets its image's priority itself, as a slideshow does for the pictures it isn't showing, that stays.
    const leads = props.src === leadImage && props.fetchPriority === undefined;
    const src = withBase(props.src, base);
    const srcSet = imageWidths && imageSrcSet(props.src, size, imageWidths);
    if (srcSet && size) {
      const candidates = srcSet
        .split(", ")
        .map((candidate) => withBase(candidate, base))
        .join(", ");
      return (
        // biome-ignore lint/a11y/useAltText: the alt text is in props, which TypeScript requires
        <img
          width={size.width}
          height={size.height}
          {...loadingProps(props, leads, size)}
          src={src}
          srcSet={candidates}
        />
      );
    }
    const Image = components?.Image;
    if (Image && size) {
      const { width: _width, height: _height, ...rest } = loadingProps(props, leads, size);
      return <Image {...rest} src={src} width={size.width} height={size.height} />;
    }
    // With no copies to choose from, `sizes` says nothing, and Next.js's image component leaves it out too.
    const plain = props.srcSet ? props : { ...props, sizes: undefined };
    // Its size, where the build knows it, so the browser keeps its space before it loads.
    // biome-ignore lint/a11y/useAltText: the alt text is in props, which TypeScript requires
    return <img width={size?.width} height={size?.height} {...loadingProps(plain, leads)} src={src} />;
  }

  return { SiteLink, SiteImage };
}
