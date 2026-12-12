import {
  CONSENT_ACCEPT_ATTRIBUTE,
  CONSENT_CODE_ATTRIBUTE,
  CONSENT_PLACEHOLDER_ATTRIBUTE,
  type ConsentSettings,
  consentSource,
  endsHeldTemplate,
} from "@goodfellow-cms/core";
import { classNameField, sanitizeHtml, useParts, useSite, withKeywords, withParts } from "@goodfellow-cms/react";
import type { ComponentConfig } from "@puckeditor/core";
import { HtmlPreview } from "./html-preview";
import { HtmlWithScripts } from "./html-scripts";

export interface CustomHtmlProps {
  html: string;
  sanitize: boolean;
  className: string;
}

/**
 * Elements that load or run something, or whose content a browser reads otherwise: a site that asks visitors first
 * holds back HTML with any of them, or with `LOADING_ATTRIBUTES` or CSS addresses, so an image or a style can't reach
 * another site before they agree. Elements that load nothing by themselves, such as a drawing (`<svg>`) or a form,
 * show at once; what loads in them is caught by its own element or attribute.
 */
const LOADING_ELEMENTS =
  /<(?:script|iframe|frame|frameset|object|embed|applet|portal|link|img|image|use|feimage|picture|source|video|audio|track|style|noscript|base|meta)[\s>/]/i;

/** Attributes that load or run something: event handlers, and addresses an element loads by itself. */
const LOADING_ATTRIBUTES = /[\s/"'](?:on[a-z-]+|src|srcset|lowsrc|dynsrc|poster|background|data|ping)\s*=/i;

/** CSS that loads something, in a style element or attribute. */
const CSS_LOADS = /url\s*\(|image-set\s*\(|@import/i;

/**
 * The tags in `html`, each without its attributes' values, quoted or not, so only attributes count, never text or what
 * a value says. A value is quoted only where its first character after `=` is a quote, as browsers read it, and a quote
 * left open runs to the end; an unquoted value runs to one of HTML's spaces (never a no-break space) or `>`, and an `=`
 * or a quote inside it starts nothing. One pass, so any length of HTML takes as long as reading it. Each comes with
 * where it starts and ends in `html`, its `>` or the end.
 */
function scanTags(html: string): { tag: string; start: number; end: number }[] {
  const tags: { tag: string; start: number; end: number }[] = [];
  let at = html.indexOf("<");
  while (at !== -1) {
    if (!/[a-z]/i.test(html[at + 1] ?? "")) {
      at = html.indexOf("<", at + 1);
      continue;
    }
    let tag = "";
    let quote = "";
    let afterEquals = false;
    let unquoted = false;
    let end = at + 1;
    for (; end < html.length; end++) {
      const c = html[end] as string;
      if (quote) {
        if (c === quote) {
          quote = "";
          tag += c;
        }
        continue;
      }
      if (c === ">") break;
      // HTML's own spaces only: a no-break space, which JavaScript's `\s` counts, starts or stays in a value.
      const space = /[\t\n\f\r ]/.test(c);
      if (unquoted) {
        if (!space) continue;
        unquoted = false;
      } else if (afterEquals && !space) {
        afterEquals = false;
        tag += c;
        if (c === '"' || c === "'") quote = c;
        else unquoted = true;
        continue;
      }
      tag += c;
      if (c === "=") afterEquals = true;
    }
    tags.push({ tag: `<${tag}>`, start: at, end });
    at = html.indexOf("<", end + 1);
  }
  return tags;
}

/**
 * Character references text often holds, which spell nothing CSS could read as loading: the rest of HTML's names are
 * too many to list, so a site that asks visitors holds HTML used as written with any other.
 */
const PLAIN_REFERENCES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  times: "×",
  deg: "°",
};

/**
 * `html` as a browser reads its CSS, for checking it only: character references spelled out, then CSS's escapes, so
 * `&#117;rl(` and `\75 rl(` read as `url(`. A name not in `PLAIN_REFERENCES` reads as `url(` inside a tag, where an
 * attribute's CSS could hold it, so it's held; in text, which CSS never reads (a style element is held anyway), it's
 * only text. A CR LF after a hex escape ends it as one character, as CSS reads it.
 */
function asCssReads(html: string): string {
  const tags = scanTags(html);
  let next = 0;
  const inTag = (at: number) => {
    while (next < tags.length && (tags[next] as { end: number }).end < at) next++;
    const tag = tags[next];
    return tag !== undefined && tag.start < at;
  };
  const spelled = html.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);?/gi, (_, name: string, at: number) => {
    if (name[0] !== "#") return PLAIN_REFERENCES[name] ?? (inTag(at) ? "url(" : "\ufffd");
    const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
  });
  return spelled.replace(/\\(?:([\da-f]{1,6})(?:\r\n|\s)?|([^\n\da-f]))/gi, (whole, hex?: string, char?: string) => {
    if (char !== undefined) return char;
    const code = Number.parseInt(hex as string, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/**
 * HTML that loads or runs something, which a site that asks visitors first holds back. CSS is looked for only in
 * tags, values included, where a style attribute or a drawing's `fill="url(…)"` can load it: a style element is held
 * as an element, and text, which CSS never reads, can say `url()` and still show at once.
 */
function loads(html: string): boolean {
  if (LOADING_ELEMENTS.test(html)) return true;
  return scanTags(html).some(({ tag, start, end }) => {
    if (LOADING_ATTRIBUTES.test(tag)) return true;
    const written = html.slice(start, end + 1);
    return CSS_LOADS.test(written) || CSS_LOADS.test(asCssReads(written));
  });
}

const escapeText = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/**
 * HTML used as written, held back in a template for the consent script, with
 * a note and a button in its place, which the script hides once the visitor
 * agrees. It's all one element's HTML, so Next.js's React never looks inside
 * it, and leaves what the script adds there alone.
 */
function heldHtml(html: string, consent: ConsentSettings): string {
  const src = /\ssrc\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/i.exec(html)?.[1];
  const words = src
    ? consent.held.replaceAll("{site}", consentSource(src.startsWith("//") ? `https:${src}` : src))
    : consent.message;
  return `<template ${CONSENT_CODE_ATTRIBUTE}="body">${html}</template><div class="gf-consent-placeholder gf-consent-inline" ${CONSENT_PLACEHOLDER_ATTRIBUTE}=""><p>${escapeText(words)}</p><button type="button" ${CONSENT_ACCEPT_ATTRIBUTE}="content">${escapeText(consent.show)}</button></div>`;
}

/**
 * HTML written by hand, such as a widget's embed code. It's made safe by
 * default: scripts, styles, frames, forms, and inline styles are left out. Used
 * as it's written, it runs on the site, but in the editor it's only shown,
 * inside a sandboxed frame, where it can't reach the admin panel, and its
 * scripts don't run. On the site they run whenever its page is shown, also
 * after moving to it on a Next.js site. On a site that asks visitors before
 * loading other sites' content, HTML that loads or runs anything waits until
 * they agree, as other sites' players do.
 */
const CustomHtml: ComponentConfig<CustomHtmlProps> = withParts(
  {
    label: "Custom HTML",
    fields: {
      // HTML, so an item's values filled into a collection's template are escaped here, as in rich text.
      html: { type: "textarea", label: "HTML", metadata: { html: true } },
      sanitize: {
        type: "radio",
        label: "Make it safe",
        // HTML used as written runs on the site: on full-stack sites, only owners may choose it.
        metadata: { owners: true },
        options: [
          { label: "Yes: leave out scripts, styles, and frames", value: true },
          { label: "No: use it exactly as written", value: false },
        ],
      },
      className: classNameField,
    },
    defaultProps: { html: "<p>Your HTML goes here.</p>", sanitize: true, className: "" },
    render: ({ html, sanitize, className: chosen, puck }) => {
      // Used as written only where an owner chose it: a block saved without the setting, or with anything else in it,
      // is made safe, as its starting value says.
      const asWritten = sanitize === false;
      const part = useParts();
      const { settings } = useSite();
      const className = part("gf-custom-html", undefined, chosen);
      if (asWritten && puck.isEditing) return <HtmlPreview html={html} className={className} />;
      // Where pages are built: the admin panel's previews render in the browser and show it at once.
      const consent = typeof document === "undefined" ? settings.consent : undefined;
      if (asWritten && consent && loads(html)) {
        // HTML that would end the template early would run before the visitor agrees, so it's made safe first, and
        // what's left that still loads anything, such as another site's image, waits all the same.
        const shown = endsHeldTemplate(html) ? sanitizeHtml(html) : html;
        if (!loads(shown)) {
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized, and loads nothing
          return <div className={className} dangerouslySetInnerHTML={{ __html: shown }} />;
        }
        // Made safe, it still can't be held: it shows nothing rather than load before the visitor agrees.
        if (endsHeldTemplate(shown)) return <div className={className || undefined} />;
        return (
          <div
            className={className || undefined}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: the editor chose to use this HTML as written; it waits for the visitor's agreement
            dangerouslySetInnerHTML={{ __html: heldHtml(shown, consent) }}
          />
        );
      }
      // Only HTML with scripts needs the browser's help, which loads React on the page.
      if (asWritten && /<script[\s>/]/i.test(html)) return <HtmlWithScripts html={html} className={className} />;
      return (
        <div
          className={className}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized unless the editor chose to use it as written
          dangerouslySetInnerHTML={{ __html: asWritten ? html : sanitizeHtml(html) }}
        />
      );
    },
  },
  {
    "gf-custom-html": "Custom HTML",
  },
);

export default withKeywords(CustomHtml, ["html", "embed", "code", "widget", "iframe", "script"]);
