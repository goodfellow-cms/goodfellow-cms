import { realpath } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { sep } from "node:path";
import { SVG_MEDIA_HEADERS } from "@goodfellow-cms/core";

/** Headers by name, each with every value rules gave it, in order. */
export type HeaderValues = Map<string, string[]>;

/** Adds `record`'s headers to `into`, leaving out a value the header has already. */
export function addHeaders(into: HeaderValues, record: Readonly<Record<string, string>>): HeaderValues {
  for (const [name, value] of Object.entries(record)) {
    const key = name.toLowerCase();
    const values = into.get(key) ?? [];
    if (!values.includes(value)) values.push(value);
    into.set(key, values);
  }
  return into;
}

/**
 * Sets the headers on `res`, a header with several values on a line each, as
 * a host joining rules sends them: browsers enforce each Content Security
 * Policy given, so a sandbox and a site's policy both hold.
 */
export function setHeaders(res: ServerResponse, headers: HeaderValues): void {
  for (const [name, values] of headers) res.setHeader(name, values.length === 1 ? (values[0] ?? "") : values);
}

/**
 * What a media library file served on its own is sandboxed by: an SVG, which
 * can hold scripts, never runs as the site's address, as hosts send
 * `SVG_MEDIA_HEADERS`. Other SVGs are the site's own pages, whose guards send
 * them to the Site address from an admin address.
 */
export function mediaFileHeaders(file: string): Readonly<Record<string, string>> {
  return file.toLowerCase().endsWith(".svg") ? SVG_MEDIA_HEADERS : {};
}

/** One rule of a `_headers` file, as Cloudflare Pages and Netlify read it. */
interface HeaderRule {
  path: RegExp;
  set: [string, string][];
  detach: string[];
}

/**
 * The rules in a `_headers` file whose patterns are paths: `*` matching
 * anything, `:name` one part of the path. Rules for a whole address, such as
 * an admin address's (`https://admin.example.org/*`), are left out, since a
 * preview on this computer has no such host: there, as on hosts that can't
 * match hosts, the guards builds put first in every page keep it apart.
 */
export function readHeaderRules(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let rule: HeaderRule | undefined;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rule = trimmed.startsWith("/") ? { path: pathPattern(trimmed), set: [], detach: [] } : undefined;
      if (rule) rules.push(rule);
      continue;
    }
    if (!rule) continue;
    if (trimmed.startsWith("!")) {
      rule.detach.push(trimmed.slice(1).trim().toLowerCase());
      continue;
    }
    const colon = trimmed.indexOf(":");
    if (colon > 0) rule.set.push([trimmed.slice(0, colon).trim(), trimmed.slice(colon + 1).trim()]);
  }
  return rules;
}

function pathPattern(pattern: string): RegExp {
  const source = pattern
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part) => {
      if (part === "*") return ".*";
      if (part.startsWith(":")) return "[^/]+";
      return part.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return new RegExp(`^${source}$`);
}

/**
 * The headers `rules` give `pathname`, in order: each rule that matches first
 * takes away the headers it detaches (`! Name`), then adds its own, so a
 * frame's rule takes the admin panel's away, as `cloudflareSiteHeaders()`
 * writes them.
 */
export function headersFor(
  rules: readonly HeaderRule[],
  pathname: string,
  into: HeaderValues = new Map(),
): HeaderValues {
  for (const rule of rules) {
    if (!rule.path.test(pathname)) continue;
    for (const name of rule.detach) into.delete(name);
    for (const [name, value] of rule.set) addHeaders(into, { [name]: value });
  }
  return into;
}

/**
 * Whether `file`, once its links are followed, is in `folder`, itself as its
 * links lead: a link in the folder never serves a file outside it, while a
 * folder that's a link, as `goodfellow content link` makes `public/media/`,
 * still serves its own files. `false` where either isn't there.
 */
export async function staysInside(folder: string, file: string): Promise<boolean> {
  try {
    const [inside, real] = await Promise.all([realpath(folder), realpath(file)]);
    return real === inside || real.startsWith(`${inside}${sep}`);
  } catch {
    return false;
  }
}

/** The path a request asks for, or `undefined` where its address can't be read. */
export function requestPath(url: string | undefined): string | undefined {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return undefined;
  }
}
