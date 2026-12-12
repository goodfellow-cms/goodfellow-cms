// What the Document viewer shows, with no React, so its web and native versions share it.

import { trimChars } from "@goodfellow-cms/core";

export interface DocumentProps {
  /** A PDF from the media library, such as `/media/bulletin.pdf`. */
  file: string;
  /** What the document is, for screen readers; its file name without it. */
  title: string;
  /** How tall the viewer is, in pixels. */
  height: number;
  linkLabel: string;
  className: string;
}

/**
 * Whether an address's path could mean another folder than it reads as: a backslash, which browsers read as a slash,
 * a dot, slash, or backslash written as a percent-encoding, which a server may read as one, or a tab, line break, or
 * other control character, which browsers take out, so it can split such an encoding where this would miss it.
 */
function hidesItsFolder(address: string): boolean {
  const path = address.split(/[?#]/)[0] ?? "";
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it looks for
  return path.includes("\\") || /[\u0000-\u001f\u007f]/.test(path) || /%(?:2e|2f|5c)/i.test(path);
}

/** Whether `address`'s path, as a browser reads it, is still under `/media/`, on the site. */
function inMediaFolder(address: string): boolean {
  if (!address.startsWith("/media/") || hidesItsFolder(address)) return false;
  try {
    return new URL(address, "https://site.invalid").pathname.startsWith("/media/");
  } catch {
    return false;
  }
}

/**
 * The PDF's address, or nothing for anything else: the media library's PDFs,
 * on the site or a storage plugin's `https://` address, and other sites'.
 */
export function documentAddress(file: string): string | undefined {
  const address = file.trim();
  if (!/\.pdf$/i.test(address.split(/[?#]/)[0] ?? "")) return undefined;
  if (address.startsWith("/")) return inMediaFolder(address) && !address.includes("..") ? address : undefined;
  return /^https:\/\/[^/]+\//i.test(address) ? address : undefined;
}

/**
 * Whether a PDF's address is the media library's, which the page shows in a
 * frame: on the site, or where the site's media storage keeps it (`storage`,
 * its files' public address). Browsers won't show a PDF in a sandboxed frame,
 * and another site could answer for a `.pdf` address with a page, so other
 * sites' PDFs are only linked, and an address is the storage's only where,
 * read as a browser reads it, it's under the storage's own folder.
 */
export function isFramedDocument(address: string, storage: string | undefined): boolean {
  if (address.startsWith("/")) return inMediaFolder(address);
  if (!storage || hidesItsFolder(address)) return false;
  try {
    const base = new URL(`${trimChars(storage, "/", { start: false })}/`);
    const shown = new URL(address);
    return (
      base.protocol === "https:" &&
      shown.protocol === "https:" &&
      shown.origin === base.origin &&
      shown.pathname.startsWith(base.pathname)
    );
  } catch {
    return false;
  }
}

/** The viewer's height, in pixels. */
export function documentHeight(height: number): number {
  const value = Number(height);
  return Number.isFinite(value) && value >= 200 ? Math.min(Math.round(value), 2000) : 800;
}
