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
const LOADING_ATTRIBUTES = /^(?:on.+|src|srcset|lowsrc|dynsrc|poster|background|data|ping)$/i;

/** CSS that loads something, in a style element or attribute. */
const CSS_LOADS = /url\s*\(|image-set\s*\(|@import/i;

/** HTML's own spaces: a no-break space, which JavaScript's `\s` counts, ends no name and no unquoted value. */
const isHtmlSpace = (c: string | undefined) => c === " " || c === "\t" || c === "\n" || c === "\f" || c === "\r";

/**
 * Elements whose content is text until their own end tag, in HTML. In a drawing (`<svg>`, `<math>`) they hold markup
 * instead, so there, content with anything a browser could read as markup reads two ways.
 */
const TEXT_ELEMENTS = new Set([
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "noscript",
  "plaintext",
]);

/**
 * Tags that break out of foreign content (`<svg>`, `<math>`) in the HTML5 tree builder. Seeing one in foreign content
 * makes the parsing context uncertain.
 */
const FOREIGN_BREAKOUT = new Set([
  "b",
  "big",
  "blockquote",
  "body",
  "br",
  "center",
  "code",
  "dd",
  "div",
  "dl",
  "dt",
  "em",
  "embed",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "hr",
  "i",
  "img",
  "li",
  "listing",
  "menu",
  "meta",
  "nobr",
  "ol",
  "p",
  "pre",
  "ruby",
  "s",
  "small",
  "span",
  "strong",
  "strike",
  "sub",
  "sup",
  "table",
  "tt",
  "u",
  "ul",
  "var",
]);

/**
 * Foreign-content integration points (`<svg>` HTML integration points other than `<title>`, and `<math>` text/HTML
 * integration points). A text-only body preserves the enclosing foreign context; nested markup makes it uncertain.
 */
const FOREIGN_INTEGRATION = new Set(["annotation-xml", "desc", "foreignobject", "mi", "mn", "mo", "ms", "mtext"]);

/** `<` followed by what starts a tag, an end tag, or a comment. */
const MARKUP = /<[a-z!?/]/i;

/** Where a comment whose `<!--` starts at `start` ends, past its `-->` or `--!>`, or -1 where it never does. */
function commentEnd(html: string, start: number): number {
  // `<!-->` and `<!--->` end at once; past them, only dashes after the `<!--` end it, so `<!--!>` and `<!---!>` go on.
  if (html[start + 4] === ">") return start + 5;
  if (html[start + 4] === "-" && html[start + 5] === ">") return start + 6;
  for (let at = html.indexOf("--", start + 4); at !== -1; at = html.indexOf("--", at + 1)) {
    if (html[at + 2] === ">") return at + 3;
    if (html[at + 2] === "!" && html[at + 3] === ">") return at + 4;
  }
  return -1;
}

/**
 * A tag's attributes from `from`, just after its name, as the HTML standard's attribute states read them: the `>`
 * that ends it, or -1 where it never does, the names of the attributes given a value, and whether `/>` closed it. A
 * value is quoted only where its first character after `=` is a quote; an `=` where a name starts is the name's, as is
 * a quote inside a name; and an unquoted value runs to a space or `>`, so an `=` or a quote inside it starts nothing.
 */
function readAttributes(html: string, from: number): { end: number; names: string[]; selfClosing: boolean } {
  const names: string[] = [];
  let state: "before" | "name" | "after" | "slash" | "beforeValue" | "unquoted" | "afterQuoted" = "before";
  let name = "";
  for (let j = from; j < html.length; j++) {
    const c = html[j] as string;
    if (state === "beforeValue") {
      if (isHtmlSpace(c)) continue;
      if (c === '"' || c === "'") {
        const close = html.indexOf(c, j + 1);
        if (close === -1) return { end: -1, names, selfClosing: false };
        j = close;
        state = "afterQuoted";
        continue;
      }
      if (c === ">") return { end: j, names, selfClosing: false };
      state = "unquoted";
      continue;
    }
    if (state === "unquoted") {
      if (c === ">") return { end: j, names, selfClosing: false };
      if (isHtmlSpace(c)) state = "before";
      continue;
    }
    if (c === ">") return { end: j, names, selfClosing: state === "slash" };
    switch (state) {
      case "slash":
      case "afterQuoted":
        // Anything else after a `/` or a quoted value starts the next attribute's name, as if a space came first.
        if (isHtmlSpace(c)) state = "before";
        else if (c === "/") state = "slash";
        else {
          name = c;
          state = "name";
        }
        break;
      case "before":
        if (c === "/") state = "slash";
        else if (!isHtmlSpace(c)) {
          // An `=` here starts a name, never a value.
          name = c;
          state = "name";
        }
        break;
      case "name":
        if (c === "=") {
          names.push(name);
          state = "beforeValue";
        } else if (c === "/") state = "slash";
        else if (isHtmlSpace(c)) state = "after";
        else name += c;
        break;
      case "after":
        if (c === "=") {
          names.push(name);
          state = "beforeValue";
        } else if (c === "/") state = "slash";
        else if (!isHtmlSpace(c)) {
          name = c;
          state = "name";
        }
        break;
    }
  }
  return { end: -1, names, selfClosing: false };
}

interface ScannedTag {
  /** Where its `<` is. */
  start: number;
  /** Where its `>` is, or the end of the HTML for a tag that never ends. */
  end: number;
  /** The names of its attributes that are given a value. */
  names: string[];
}

/** Whether an end tag `</name` at `at` in `lower` is one: followed by a space, `/` or `>`. */
function endTagAt(lower: string, name: string, at: number): boolean {
  if (!lower.startsWith(`</${name}`, at)) return false;
  const after = lower[at + name.length + 2];
  return isHtmlSpace(after) || after === "/" || after === ">";
}

/**
 * Where the text of an element `name` whose content is text, starting at `from`, ends: the start of its end tag, or
 * -1 where it never does. A script's end tag ends it only outside a comment's `<script>`, as the standard's script
 * states say: `<!--<script>` … `</script>` inside a script is still the script.
 */
function textEnd(lower: string, name: string, from: number): number {
  if (name !== "script") {
    for (let at = lower.indexOf(`</${name}`, from); at !== -1; at = lower.indexOf(`</${name}`, at + 1)) {
      if (endTagAt(lower, name, at)) return at;
    }
    return -1;
  }
  let state: "data" | "escaped" | "double" = "data";
  for (let i = from; i < lower.length; ) {
    if (state === "data" && lower.startsWith("<!--", i)) {
      state = "escaped";
      i += 4;
      // Dashes and a `>` straight after end it again: `<!-->`, `<!--->`.
      while (lower[i] === "-") i++;
      if (lower[i] === ">") {
        state = "data";
        i++;
      }
      continue;
    }
    if (state !== "data" && lower.startsWith("-->", i)) {
      state = "data";
      i += 3;
      continue;
    }
    if (endTagAt(lower, "script", i)) {
      if (state !== "double") return i;
      state = "escaped";
      i += "</script".length;
      continue;
    }
    if (state === "escaped" && lower.startsWith("<script", i)) {
      const after = lower[i + "<script".length];
      if (isHtmlSpace(after) || after === "/" || after === ">") {
        state = "double";
        i += "<script".length;
        continue;
      }
    }
    i++;
  }
  return -1;
}

/**
 * The tags in `html`, start and end tags, read as the HTML standard's tokenizer reads them: comments (`<!-- -->`,
 * `<!-->`), bogus comments (`<!x>`, `<?x>`, `</ x>`) and the text of elements whose content is text are passed over,
 * and attributes' values, quoted or not, never start or end anything. Each character is read a bounded number of
 * times, so any length of HTML takes as long as reading it.
 *
 * `unclear` is true where a browser could read it another way, or where it leaves something open that changes how
 * what follows it on the page reads: inside a drawing (`<svg>`, `<math>`), or after a foreign-content breakout makes
 * the context uncertain, where a `<title>` or a `<style>` holds markup and `<![CDATA[` is text to `]]>`, an element
 * whose content is text, or `<![CDATA[`, holding what could be markup; `<plaintext>`, which never ends; an unbalanced
 * `<template>`; or a comment, tag, drawing, or text element left open to the end. `hasTemplate` reports any
 * `<template>` tag so `unsafeToHold()` still refuses to nest templates inside the consent wrapper.
 */
function scanHtml(html: string): { tags: ScannedTag[]; unclear: boolean; hasTemplate: boolean } {
  const tags: ScannedTag[] = [];
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const foreign: ("svg" | "math")[] = [];
  let foreignUncertain = false;
  let templateDepth = 0;
  let hasTemplate = false;
  const unclear = () => ({ tags, unclear: true, hasTemplate });
  const inForeign = () => foreign.length > 0 || foreignUncertain;
  let at = html.indexOf("<");
  while (at !== -1) {
    if (html.startsWith("<!--", at)) {
      const end = commentEnd(html, at);
      if (end === -1) return unclear();
      at = html.indexOf("<", end);
      continue;
    }
    if (inForeign() && html.startsWith("<![CDATA[", at)) {
      const comment = html.indexOf(">", at + 2);
      const cdata = html.indexOf("]]>", at + 9);
      if (comment === -1 || cdata === -1) return unclear();
      const end = Math.max(comment + 1, cdata + 3);
      if (MARKUP.test(html.slice(at + 1, end))) return unclear();
      at = html.indexOf("<", end);
      continue;
    }
    const closing = html[at + 1] === "/";
    const nameStart = closing ? at + 2 : at + 1;
    if (!/[a-z]/i.test(html[nameStart] ?? "")) {
      // `<!x>`, `<?x>` and `</ x>` are comments to the first `>`; `</>` is nothing; any other `<` is text.
      if (
        html[at + 1] === "!" ||
        html[at + 1] === "?" ||
        (closing && nameStart < html.length && html[nameStart] !== ">")
      ) {
        const end = html.indexOf(">", at + 2);
        if (end === -1) return unclear();
        at = html.indexOf("<", end + 1);
      } else at = html.indexOf("<", at + 1);
      continue;
    }
    let nameEnd = nameStart;
    while (nameEnd < html.length && !isHtmlSpace(html[nameEnd]) && html[nameEnd] !== "/" && html[nameEnd] !== ">") {
      nameEnd++;
    }
    const name = lower.slice(nameStart, nameEnd);
    const { end, names, selfClosing } = readAttributes(html, nameEnd);
    tags.push({ start: at, end: end === -1 ? html.length : end, names });
    if (end === -1) return unclear();
    if (closing) {
      if (name === "svg" || name === "math") {
        if (!foreignUncertain && foreign[foreign.length - 1] === name) foreign.pop();
        else if (inForeign()) foreignUncertain = true;
      } else if (name === "template") {
        hasTemplate = true;
        if (inForeign() || templateDepth === 0) return unclear();
        templateDepth--;
      }
    } else {
      if (name === "plaintext") return unclear();
      if (name === "template") {
        hasTemplate = true;
        if (inForeign()) return unclear();
        templateDepth++;
      } else if (name === "svg" || name === "math") {
        if (!selfClosing) foreign.push(name);
      } else if (foreign.length > 0 && FOREIGN_BREAKOUT.has(name)) {
        foreignUncertain = true;
      } else if (foreign.length > 0 && !foreignUncertain && FOREIGN_INTEGRATION.has(name)) {
        if (!selfClosing) {
          const close = textEnd(lower, name, end + 1);
          if (close !== -1 && !MARKUP.test(html.slice(end + 1, close))) {
            at = close;
            continue;
          }
          foreignUncertain = true;
        }
      }
      const confirmedForeign = foreign.length > 0 && !foreignUncertain;
      if (TEXT_ELEMENTS.has(name) && !(confirmedForeign && selfClosing)) {
        const close = textEnd(lower, name, end + 1);
        if (close === -1) return unclear();
        if (inForeign() && MARKUP.test(html.slice(end + 1, close))) return unclear();
        at = close;
        continue;
      }
    }
    at = html.indexOf("<", end + 1);
  }
  if (templateDepth !== 0 || foreign.length > 0) return unclear();
  return { tags, unclear: false, hasTemplate };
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
  const { tags } = scanHtml(html);
  let next = 0;
  const inTag = (at: number) => {
    while (next < tags.length && (tags[next] as { end: number }).end < at) next++;
    const tag = tags[next];
    return tag !== undefined && tag.start < at;
  };
  const spelled = html.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);?/gi, (_, name: string, at: number) => {
    if (name[0] !== "#") {
      // Only the table's own names: `&constructor;` is no reference, and reads as one that may spell CSS.
      if (Object.hasOwn(PLAIN_REFERENCES, name)) return PLAIN_REFERENCES[name] as string;
      return inTag(at) ? "url(" : "\ufffd";
    }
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
 * HTML the consent template can't hold as written: HTML that would end it early, contains a `<template>` of its own,
 * or that `scanHtml()` can't read one way, which may leave a comment, a value, or a text element open, so the browser
 * reads the template's end, the note and button, and the rest of the page as part of it.
 */
const unsafeToHold = (html: string) => {
  if (endsHeldTemplate(html)) return true;
  const { unclear, hasTemplate } = scanHtml(html);
  return unclear || hasTemplate;
};

/**
 * HTML that loads or runs something, which a site that asks visitors first holds back. CSS is looked for only in
 * tags, values included, where a style attribute or a drawing's `fill="url(…)"` can load it: a style element is held
 * as an element, and text, which CSS never reads, can say `url()` and still show at once.
 */
function loads(html: string): boolean {
  if (LOADING_ELEMENTS.test(html)) return true;
  // HTML a browser could read another way, or that leaves something open, may hide a handler, so it counts as loading.
  const { tags, unclear } = scanHtml(html);
  if (unclear) return true;
  return tags.some(({ start, end, names }) => {
    if (names.some((name) => LOADING_ATTRIBUTES.test(name))) return true;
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
        // HTML that would end the template early would run before the visitor agrees, and HTML that may leave
        // something open would hide the note, the button, and the rest of the page in it, so either is made safe
        // first, and what's left that still loads anything, such as another site's image, waits all the same.
        const shown = unsafeToHold(html) ? sanitizeHtml(html) : html;
        if (!loads(shown)) {
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized, and loads nothing
          return <div className={className} dangerouslySetInnerHTML={{ __html: shown }} />;
        }
        // Made safe, it still can't be held: it shows nothing rather than load before the visitor agrees.
        if (unsafeToHold(shown)) return <div className={className || undefined} />;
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
