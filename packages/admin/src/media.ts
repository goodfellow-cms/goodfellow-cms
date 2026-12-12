import { entryTitle, extensionOf, MEDIA_DIR, mediaKind, type SiteContent } from "@goodfellow-cms/core";
import { pageTitle } from "./changes.js";

export {
  ALLOWED_EXTENSIONS,
  extensionOf,
  fileName,
  MAX_UPLOAD_BYTES,
  type MediaKind,
  mediaKind,
  uploadName,
} from "@goodfellow-cms/core";

/** Files in `public/media/` are served from `/media/` on the site. */
export const MEDIA_URL_PREFIX = "/media/";

/** `public/media/photo.jpg` → `/media/photo.jpg`. */
export function mediaUrl(path: string): string {
  return `${MEDIA_URL_PREFIX}${path.slice(MEDIA_DIR.length + 1)}`;
}

/** `/media/photo.jpg` → `public/media/photo.jpg`, or `undefined` for addresses outside the media folder. */
export function mediaPath(url: string): string | undefined {
  if (!url.startsWith(MEDIA_URL_PREFIX)) return undefined;
  let rest: string;
  try {
    // Checked as decoded, since `%2e%2e` is `..` once it's a file's name.
    rest = decodeURIComponent(url.slice(MEDIA_URL_PREFIX.length).split(/[?#]/)[0] ?? "");
  } catch {
    // A `%` that starts no escape, as in `/media/100%.jpg`.
    return undefined;
  }
  if (!rest || rest.split(/[/\\]/).some((part) => part === "" || part === "." || part === "..")) return undefined;
  return `${MEDIA_DIR}/${rest}`;
}

/** A file size in words: `2.4 MB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Where a media file is used, by name, so editors know what deleting or replacing it affects. */
export function mediaUsage(
  content: SiteContent,
  url: string,
  names: {
    header: string;
    footer: string;
    settings: string;
    css: string;
    menus?: string;
    code?: string;
    redirects?: string;
  },
): string[] {
  // The address on its own, never the start of another, such as /media/a.jpg in /media/a.jpg-old.jpg.
  const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const address = new RegExp(`(?<![\\w.~%/:-])${escaped}(?![\\w~%-]|[./][\\w])`);
  const uses = (value: unknown) => value !== undefined && address.test(JSON.stringify(value));
  const used: string[] = [];
  const add = (name: string | undefined, value: unknown) => {
    if (name && !used.includes(name) && uses(value)) used.push(name);
  };
  add(names.settings, content.settings);
  add(names.menus, [content.menus, content.languageMenus]);
  add(names.header, [content.header, Object.values(content.languageLayouts ?? {}).map((layout) => layout.header)]);
  add(names.footer, [content.footer, Object.values(content.languageLayouts ?? {}).map((layout) => layout.footer)]);
  for (const page of content.pages) if (uses(page.content)) used.push(pageTitle(page));
  for (const collection of content.collections) {
    if (uses(collection.settings)) used.push(collection.settings.name);
    for (const entry of collection.entries) if (uses(entry.content)) used.push(entryTitle(entry));
  }
  add(names.css, content.customCss);
  add(names.code, content.code);
  add(names.redirects, content.redirects);
  return used;
}

/** The addresses of the site's uploaded images, such as `/media/photo.jpg`. */
export function siteImages(media: string[]): string[] {
  return media.filter((path) => mediaKind(path) === "image").map(mediaUrl);
}

/**
 * Every media file the site has, as `public/media/…` paths: those in the
 * site's own files and those a plugin keeps outside them
 * (`content/media-storage.json`), which content refers to the same way.
 */
export function allMedia(content: Pick<SiteContent, "mediaStorage">, media: readonly string[]): string[] {
  const stored = Object.keys(content.mediaStorage?.files ?? {}).flatMap((url) => mediaPath(url) ?? []);
  return [...new Set([...media, ...stored])];
}

/** Whether a plugin keeps a media file outside the site's own files. */
export function isStoredMedia(content: Pick<SiteContent, "mediaStorage">, url: string): boolean {
  return Object.hasOwn(content.mediaStorage?.files ?? {}, url);
}

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
  vtt: "text/vtt",
};

/** The type to show a file as, from its name. Needed so browsers display SVGs from memory. */
export function mediaType(name: string): string {
  return TYPES[extensionOf(name)] ?? "application/octet-stream";
}
