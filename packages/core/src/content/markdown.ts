import { decodeHTML, decodeHTMLStrict } from "entities";
import { Marked, type Token, type Tokens } from "marked";
import { Lexer, parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { isExternalLink, isSafeUrl, NEW_TAB } from "../external-links.js";

export { isSafeUrl };

import { CURRENT_VERSION } from "../migrations/index.js";
import { trimChars } from "../trim.js";
import type { CollectionFile } from "./schemas.js";
import { withoutTags } from "./tags.js";

/**
 * Markdown entries: `<slug>.md` files in collections whose settings say
 * `markdown: { body }`. The body field is the Markdown after the front matter,
 * and every other field is in the front matter (YAML), beside `version`:
 *
 *     ---
 *     version: 1
 *     title: Writing blocks
 *     ---
 *
 *     Blocks are React components…
 */

/** Front matter between two lines of `---`, each a whole line, so `title: Foo ---` never ends it. */
const FRONT_MATTER = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** The most anchors (`&`) and aliases (`*`) front matter may use; the YAML library reads many slowly. */
export const MAX_FRONT_MATTER_ANCHORS = 100;

/**
 * Front matter's YAML, read only where it has no more than `MAX_FRONT_MATTER_ANCHORS` anchors and aliases, counted from
 * its tokens so a string or comment that holds `&` or `*` doesn't count. Throws, as the YAML library does, otherwise.
 */
export function parseFrontMatter(yaml: string): unknown {
  let marks = 0;
  for (const token of new Lexer().lex(yaml)) {
    if ((token.startsWith("&") || token.startsWith("*")) && ++marks > MAX_FRONT_MATTER_ANCHORS) {
      throw new Error(`it uses more than ${MAX_FRONT_MATTER_ANCHORS} anchors (&) and aliases (*)`);
    }
  }
  return parseYaml(yaml);
}

/**
 * Reads a Markdown entry into the same shape as a JSON entry, `{ version, fields }`,
 * with the body under `body`. Throws with a plain message if the file can't be read.
 */
export function parseMarkdownEntry(text: string, body: string): Record<string, unknown> {
  const match = FRONT_MATTER.exec(text);
  if (!match) throw new Error('must start with front matter: a line "---", the fields, then another "---".');
  let front: unknown;
  try {
    front = parseFrontMatter(match[1] ?? "") ?? {};
  } catch (error) {
    throw new Error(`has front matter that isn't valid YAML (${(error as Error).message.split("\n")[0]}).`);
  }
  if (front === null || typeof front !== "object" || Array.isArray(front)) {
    throw new Error("must have front matter that lists fields, such as `title: My page`.");
  }
  // Fields' names are lowercase, so the schedule's times and the translation's details can't be one.
  const { version, showFrom, hideAfter, notPublished, inLanguage, translationOf, translatedFrom, ...fields } =
    front as Record<string, unknown>;
  const markdown = text
    .slice(match[0].length)
    .replace(/^\r?\n/, "")
    .trimEnd();
  return {
    version,
    ...(showFrom !== undefined && { showFrom }),
    ...(hideAfter !== undefined && { hideAfter }),
    ...(notPublished !== undefined && { notPublished }),
    ...(inLanguage !== undefined && { inLanguage }),
    ...(translationOf !== undefined && { translationOf }),
    ...(translatedFrom !== undefined && { translatedFrom }),
    fields: { ...fields, [body]: markdown },
  };
}

/**
 * Writes a Markdown entry: `version`, the schedule's times, the translation's
 * details and the fields in the collection's order in the front matter (then
 * any others, alphabetically), and the body after it.
 */
export function serializeMarkdownEntry(
  settings: CollectionFile,
  fields: Record<string, unknown>,
  schedule: {
    showFrom?: string;
    hideAfter?: string;
    notPublished?: true;
    inLanguage?: string;
    translationOf?: string;
    translatedFrom?: string;
  } = {},
): string {
  const body = settings.markdown?.body;
  if (!body) throw new Error("The collection doesn't store its entries as Markdown.");
  const front: Record<string, unknown> = {
    version: CURRENT_VERSION.entry,
    ...(schedule.showFrom && { showFrom: schedule.showFrom }),
    ...(schedule.hideAfter && { hideAfter: schedule.hideAfter }),
    ...(schedule.notPublished && { notPublished: true }),
    ...(schedule.inLanguage && { inLanguage: schedule.inLanguage }),
    ...(schedule.translationOf && { translationOf: schedule.translationOf }),
    ...(schedule.translatedFrom && { translatedFrom: schedule.translatedFrom }),
  };
  const known = settings.fields.map((field) => field.name).filter((name) => name !== body);
  const others = Object.keys(fields)
    .filter((name) => name !== body && !known.includes(name))
    .sort();
  for (const name of [...known, ...others]) {
    if (fields[name] !== undefined) front[name] = fields[name];
  }
  const markdown = typeof fields[body] === "string" ? fields[body].trimEnd() : "";
  const yaml = stringifyYaml(front, { lineWidth: 0 });
  return markdown ? `---\n${yaml}---\n\n${markdown}\n` : `---\n${yaml}---\n`;
}

/** A heading in Markdown, with the id its anchor gets. */
export interface MarkdownHeading {
  depth: number;
  text: string;
  id: string;
}

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => escapes[character] ?? character);
}

/**
 * Escapes markup in text that may already hold character references, such
 * as `&amp;`, which stay as they are, as marked leaves them in its text, so
 * they show as the character they name.
 */
function escapeText(text: string): string {
  return text.replace(/&(?!#?\w+;)|[<>"']/g, (character) => escapes[character] ?? character);
}

/**
 * Lowercase words joined by hyphens, as GitHub makes heading anchors:
 * "Writing blocks" → `writing-blocks`. Ids starting `gf-` are Goodfellow's
 * own, which its scripts look up (`gf-site`, `gf-consent`), so a heading's
 * gets `section-` before it.
 */
export function headingSlug(text: string): string {
  const slug =
    withoutTags(text.toLowerCase())
      .replace(/&[a-z]+;|&#\d+;/g, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "section";
  return slug.startsWith("gf-") ? `section-${slug}` : slug;
}

/** Gives headings unique ids in document order, numbering repeats: `setup`, `setup-1`. */
function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = headingSlug(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

/** Plain text of inline Markdown tokens, for headings' ids and lists of them. */
function plainText(tokens: Tokens.Generic[] | undefined): string {
  return (tokens ?? [])
    .map((token) => ("tokens" in token && token.tokens ? plainText(token.tokens) : "text" in token ? token.text : ""))
    .join("");
}

/** The headings in Markdown, in order, with the ids `markdownToHtml` gives them. */
export function markdownHeadings(markdown: string): MarkdownHeading[] {
  const slug = slugger();
  const headings: MarkdownHeading[] = [];
  const marked = new Marked({ gfm: true });
  for (const token of marked.lexer(markdown)) {
    if (token.type === "heading") {
      const text = plainText((token as Tokens.Heading).tokens);
      headings.push({ depth: (token as Tokens.Heading).depth, text, id: slug(text) });
    }
  }
  return headings;
}

/** What the admin panel's formatted editor can show and save as Markdown without losing anything. */
const FORMATTABLE = new Set([
  "space",
  "paragraph",
  "heading",
  "code",
  "hr",
  "blockquote",
  "list",
  "list_item",
  "text",
  "strong",
  "em",
  "del",
  "codespan",
  "link",
  "br",
  "escape",
]);

/**
 * Whether Markdown only uses what a formatted editor can show: headings,
 * paragraphs, lists, quotes, code, links, bold, italic, and strikethrough. Tables,
 * images, HTML, task lists, and link definitions can only be edited as Markdown.
 */
export function canFormatMarkdown(markdown: string): boolean {
  let formattable = true;
  const marked = new Marked({ gfm: true });
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (!FORMATTABLE.has(token.type) || (token.type === "list_item" && (token as Tokens.ListItem).task)) {
      formattable = false;
    }
  });
  return formattable;
}

export interface MarkdownOptions {
  /**
   * Turns a code block into highlighted HTML, or returns `undefined` to show it
   * plain. Its result is used as it is, so it must escape the code itself.
   */
  highlight?(code: string, language: string): string | undefined;
  /** Makes links to other sites open in a new tab. `siteUrl` is the site's own address, whose links don't. */
  externalLinks?: { newTab: boolean; siteUrl?: string };
}

/** A part of rendered Markdown: HTML, or a code block that isn't inside anything else. */
export type MarkdownPart =
  | { kind: "html"; html: string }
  | { kind: "code"; code: string; language: string; html: string };

function markdownRenderer(options: MarkdownOptions) {
  const slug = slugger();
  const marked = new Marked({ gfm: true, async: false });
  const renderCode = (text: string, lang: string | undefined) => {
    const language = (lang ?? "").trim().split(/\s+/)[0] ?? "";
    const highlighted = options.highlight?.(text, language);
    if (highlighted !== undefined) return { language, html: highlighted };
    const className = language ? ` class="language-${escapeHtml(language)}"` : "";
    return { language, html: `<pre><code${className}>${escapeHtml(text)}\n</code></pre>` };
  };
  marked.use({
    renderer: {
      html({ text }) {
        return escapeHtml(text);
      },
      // Marked prints text that follows an inline <pre>, <code>, <kbd>, or <script> as it is, taking it as raw HTML
      // inside one. Those tags are escaped here, so their text is ordinary text, and is escaped too, keeping the
      // character references marked leaves in it.
      text(token) {
        if ("tokens" in token && token.tokens) return false;
        return "escaped" in token && token.escaped ? escapeText(token.text) : false;
      },
      heading({ tokens, depth }) {
        const id = slug(plainText(tokens));
        return `<h${depth} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (!isSafeUrl(href)) return text;
        const newTab = options.externalLinks?.newTab && isExternalLink(href, options.externalLinks.siteUrl);
        const target = newTab ? ` target="${NEW_TAB.target}" rel="${NEW_TAB.rel}"` : "";
        return `<a href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(decodeHTMLStrict(title))}"` : ""}${target}>${text}</a>`;
      },
      image({ href, title, text }) {
        if (!isSafeUrl(href)) return escapeHtml(text);
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(decodeHTMLStrict(title))}"` : ""}>`;
      },
      code({ text, lang }) {
        return `${renderCode(text, lang).html}\n`;
      },
    },
  });
  return { marked, renderCode };
}

/**
 * Renders Markdown as `markdownToHtml` does, but with each code block that isn't
 * inside a list or quote as a part of its own, so it can be shown with a copy button.
 */
export function markdownParts(markdown: string, options: MarkdownOptions = {}): MarkdownPart[] {
  const { marked, renderCode } = markdownRenderer(options);
  const tokens = marked.lexer(markdown);
  const parts: MarkdownPart[] = [];
  let pending: Token[] = [];
  const flush = () => {
    if (pending.length === 0) return;
    const html = marked.parser(Object.assign(pending, { links: tokens.links }));
    if (html.trim()) parts.push({ kind: "html", html });
    pending = [];
  };
  for (const token of tokens) {
    if (token.type !== "code") {
      pending.push(token);
      continue;
    }
    flush();
    const { text, lang } = token as Tokens.Code;
    parts.push({ kind: "code", code: text, ...renderCode(text, lang) });
  }
  flush();
  return parts;
}

/**
 * Turns Markdown, including GitHub's tables and strikethrough, into HTML that's
 * safe to put in a page: HTML in the Markdown is shown as text, and links and
 * images may only use addresses that can't run code. Headings get ids, as
 * `markdownHeadings` lists them, so they can be linked to.
 */
export function markdownToHtml(markdown: string, options: MarkdownOptions = {}): string {
  return markdownRenderer(options).marked.parse(markdown) as string;
}

/** The text of Markdown without its formatting, such as for a summary. */
export function markdownText(markdown: string): string {
  return decodeHTML(markdownToHtml(markdown).replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const escapeHtmlLine = (line: string) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/**
 * A line of a block of HTML with its Markdown written as text: once the block's HTML is escaped, it's no longer a
 * block of HTML, so the lines it held would be read as Markdown, where the site shows them as text.
 */
function markdownAsText(line: string): string {
  return (
    line
      .replace(/[\\`*_[\]~|]/g, "\\$&")
      .replace(/^(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|=+\s*$|-+\s*$)/, "\\$1")
      .replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2")
      // Addresses and email addresses, which GitHub's Markdown makes links of, as text too.
      .replace(/\b(https?|ftp):/gi, "$1\\:")
      .replace(/\b(www)\./gi, "$1\\.")
      .replace(/@/g, "\\@")
  );
}

/** A table row's cells, split where GitHub's Markdown splits them: at each `|` not escaped with `\`. */
function tableCells(row: string): string[] {
  const cells: string[] = [];
  let start = 0;
  for (let at = 0; at < row.length; at++) {
    if (row[at] === "\\") at++;
    else if (row[at] === "|") {
      cells.push(row.slice(start, at));
      start = at + 1;
    }
  }
  cells.push(row.slice(start));
  return cells;
}

/**
 * A `<` another program could read as the start of a tag, a comment, or the like, whose name may hold more characters in
 * some than HTML's own do: `<a:b>`. A closing tag counts, as it can start a block of HTML, in which programs read more as
 * tags than they do elsewhere, but not an address, as in `<https://example.com>` and `</a@example.com>`.
 */
const TAG_START =
  /<(?:(?=[!?])|(?=\/?[a-z_:\u0080-\uffff])(?!(?:https?|ftps?|mailto):[^\n<>]*>|tel:[^\s<>]*>|[^\s<>@"'=]{1,200}@[^\s<>@"'=]{1,200}>))/gi;

/** The start of attributes or a command in kramdown, Jekyll's Markdown, which are text in the others: `{: .wide}`. */
const ATTRIBUTES_START = /\{(?=:)|\\[\s\S]/g;

/**
 * `text` with the `{` that could start attributes written as `brace`. A backslash that escapes it goes: before `brace`
 * it would be shown, or escape that instead.
 */
const withoutAttributes = (text: string, brace: string) =>
  text.replace(ATTRIBUTES_START, (found, at: number) =>
    found === "{" || (found === "\\{" && text[at + 2] === ":") ? brace : found,
  );

/** Text that isn't HTML as the site reads it, with what another program could read as a tag or attributes escaped. */
const tagsAsText = (text: string) => withoutAttributes(text.replace(TAG_START, "&lt;"), "&#123;");

/**
 * A link's, a picture's, or a definition's address and title, with the tags in them as text. An address keeps leading
 * where it does, so it's written with no `<` that could start a tag, rather than with an escape: `<my file.png>` as
 * `my%20file.png`, and `/a<b/c` as `/a%3Cb/c`, which is how browsers ask for them.
 */
const addressAsText = (text: string) =>
  tagsAsText(
    text.replace(
      /((?:\]\(|\[(?!\^)[^\]\n]{1,999}\]:)\s{0,20})(<[^<>\n]*>|[^\s<]\S*)/,
      (_, before: string, address: string) => {
        const bare =
          address.startsWith("<") && address.search(TAG_START) === 0
            ? address
                .slice(1, -1)
                .replace(/\\.|[()]/g, (found) => (found.length > 1 ? found : `\\${found}`))
                .replace(/\s/g, encodeURIComponent)
            : address;
        return before + withoutAttributes(bare.replace(TAG_START, "%3C"), "%7B");
      },
    ),
  );

/** A reference link's definition with its tags as text: every `<` of a footnote, whose words some programs show. */
const definitionAsText = (raw: string) => (/^\s*\[\^/.test(raw) ? raw.replace(/</g, "&lt;") : addressAsText(raw));

/** How far back `touchesAddress()` looks for the start of a word. */
const LONGEST_WORD = 200;

/**
 * Whether what's at `at` touches a bare web or email address, which some programs take a backtick or a backslash after
 * it into. A word too long to look back over counts as one, and one ends only where they all end it: some take a byte
 * order mark or a no-break space into an address.
 */
function touchesAddress(source: string, at: number): boolean {
  const before = source.slice(Math.max(0, at - LONGEST_WORD), at);
  const word = /[^ \t\n]*$/.exec(before)?.[0] ?? "";
  if (word.length === LONGEST_WORD || /:\/\/|www\.|@/i.test(word)) return true;
  // One after a backtick may start before it: ``a`b@example.com``.
  return !!word && /^`+[^\s@]{1,200}@/.test(source.slice(at, at + 2 * LONGEST_WORD));
}

/**
 * Whether every program finds a block of code between its fences: not where it has no closing one, which ends in
 * different places, nor where the first may be a table's header, nor where a line in it is a closing one but for the
 * spaces or tabs around it, which some programs allow there.
 */
function isClosedFence(raw: string): boolean {
  // Only spaces and tabs may follow the closing one in every program, not a no-break space.
  const lines = trimChars(raw, " \t\n", { start: false }).split("\n");
  const [first = ""] = lines;
  const opening = /^\s*(`{3,}|~{3,})/.exec(first)?.[1];
  const closing = /^ {0,3}(`{3,}|~{3,})$/.exec(lines.at(-1) ?? "")?.[1];
  if (lines.length < 2 || first.includes("|") || !opening) return false;
  // One that starts with the opening one has its character, and at least its length.
  const closes = (line: string) => line.startsWith(opening) && /^(?:`+|~+)$/.test(line);
  return !!closing && closes(closing) && !lines.slice(1, -1).some((line) => closes(line.trim()));
}

/**
 * `written`, the text up to `end`, with a `<` or a `{` at its end as text where it could start a tag or attributes with
 * what's after it, which the site reads on its own: `<` before the picture `![CDATA[]](/x)`.
 */
function endAsText(written: string, source: string, end: number): string {
  const next = source.slice(end - 1, end + LONGEST_WORD);
  if (written.endsWith("<") && next.search(TAG_START) === 0) return `${written.slice(0, -1)}&lt;`;
  if (written.endsWith("{") && next.startsWith("{:")) return withoutAttributes(`${written}:`, "&#123;").slice(0, -1);
  return written;
}

/**
 * Whether some programs end the code in `raw` before its end, or find none: they look for as many backticks as it starts
 * with, also in a longer run of them, may take a single one with a space after it as text, and look for the end of `~~`
 * first. In a table's row (`inRow`), they may read any code as if it had a single one.
 */
function isCutShort(raw: string, inRow: boolean): boolean {
  const ticks = /^`+/.exec(raw)?.[0] ?? "";
  const inside = raw.slice(ticks.length, -ticks.length);
  return inside.includes(ticks) || inside.includes("~~") || ((inRow || ticks.length === 1) && /^\s/.test(inside));
}

/** What may be before a fence on its line in every program: spaces, quotes' markers, and list items'. */
const FENCE_LEAD = /^(?: |>|[-*+] |\d{1,9}[.)] )*$/;

/**
 * Whether each line of the fence at `at`, `count` lines long, is in the quotes and list items its first line is in: with
 * the same `>`s and at least the same indent. A line that isn't ends the list or the quote in some programs, and the code
 * with it, while others take it as code all the same.
 */
function staysInside(source: string, at: number, count: number): boolean {
  let start = source.lastIndexOf("\n", at - 1) + 1;
  const lead = source.slice(start, at);
  if (!FENCE_LEAD.test(lead)) return false;
  const inside = lead.replace(/[^>]/g, " ");
  const quotes = inside.slice(0, inside.lastIndexOf(">") + 1);
  for (let line = 1; line < count; line++) {
    start = source.indexOf("\n", start) + 1;
    if (start === 0) return false;
    if (source.startsWith(inside, start)) continue;
    // A blank line needs no indent.
    const end = source.indexOf("\n", start);
    const text = source.slice(start, end < 0 ? source.length : end);
    if (!text.startsWith(quotes) || /[^ \t]/.test(text.slice(quotes.length))) return false;
  }
  return true;
}

/**
 * What may be before a fence on its line in some program: what `FENCE_LEAD` has, tabs, a definition's `:`, and a `|`
 * after a marker.
 */
const ANY_LEAD = /^(?:[ \t>]|[-*+:][ \t|]|\d{1,9}[.)][ \t|])*/;

/** Whether a line has nothing in it but a quote's `>`: one indented further is text in a paragraph in most programs. */
const isBlank = (line: string) => /^(?: {0,3}>(?: {0,4}>)*)?[ \t]*$/.test(line);

/** How far back `followsIndented()` looks for a blank line. */
const LONGEST_BLOCK = 2000;

/**
 * Whether what's at `at` comes, with no blank line between, after a line of a list, a quote, or indented code that's
 * indented further than it is: some programs read it as more of that, up to a blank line.
 */
function followsIndented(source: string, at: number): boolean {
  const start = source.lastIndexOf("\n", at - 1) + 1;
  const from = Math.max(0, start - LONGEST_BLOCK);
  const lines = source.slice(from, start).split("\n").slice(0, -1).reverse();
  const width = (text: string) => text.replace(/\t/g, "    ").length;
  const quotes = (text: string) => text.split(">").length;
  const indent = width(source.slice(start, at));
  for (const line of lines) {
    // A quote's line with nothing in it is blank only inside the quote.
    if (isBlank(line)) return quotes(line) > quotes(source.slice(start, at));
    const lead = ANY_LEAD.exec(line)?.[0] ?? "";
    if (width(lead) > indent && (width(lead) > 3 || lead.trim())) return true;
  }
  return from > 0;
}

/** A line kramdown takes as a fence and others as code in a paragraph. */
const FENCE_WITH_BACKTICK = /^`{3,}[^`]+`/;

/** A line that starts or ends a block of code in a fence, its indent aside. */
const FENCE_LINE = /^(?:`{3,}[^`]*$|~{3,})/;

/** Characters some programs end a line at, and Markdown doesn't. */
const OTHER_LINE_BREAK = /[\u2028\u2029]/;

/**
 * Whether a line could be a fence in some programs and not in others: one with a line break Markdown doesn't count, one
 * with a backtick after the fence, or one where a definition's address or title may be: after a `]:` with nothing after
 * it, or with a quote or a parenthesis that may open a title, and no blank line between them. This looks at the lines
 * alone, not at what the site finds.
 */
function hasUncertainFence(markdown: string): boolean {
  let open = false;
  let defines = false;
  for (const line of markdown.split("\n")) {
    if (OTHER_LINE_BREAK.test(line) && /`{3}|~{3}/.test(line)) return true;
    if (FENCE_WITH_BACKTICK.test(line.replace(ANY_LEAD, ""))) return true;
    const text = line.replace(/^[ \t>]+/, "");
    if (!text) defines = open = false;
    else if (open && FENCE_LINE.test(text)) return true;
    else {
      const at = text.lastIndexOf("]:");
      if (at >= 0) {
        defines = true;
        open = !text.slice(at + 2).trim();
      }
      if (defines && /["'(]/.test(text)) open = true;
    }
  }
  return false;
}

/**
 * The start of what may be a list item, a quote, a definition, or a footnote, after which programs measure indents
 * differently.
 */
const CONTAINER_START = /^[ \t]*(?:>|(?:[-*+:]|\d{1,9}[.)])(?:\s|$)|\[\^)/m;

/** The line under a table's header, with the spaces and quotes' markers before it. */
const TABLE_DELIMITER = /^[ \t>]*[|:-][|:\- \t]*$/;

/** How many times Markdown is read again, at most, for HTML that only became HTML once other HTML was text. */
const HTML_PASSES = 8;

/** What starts a template tag in Jekyll, Eleventy, or Hugo, or an escaped character, whose backslash may be for a brace. */
const TEMPLATE_START = /\{(?=[{%])|\\[\s\S]/g;

/**
 * An address in Markdown: a link's or a picture's, a definition's, or a bare one, up to the end of the link's text it's
 * in, if any. A link's without angle brackets is only its start, as `addressEnd` finds where it ends.
 */
const ADDRESS = new RegExp(
  [
    /\]\(\s*(?:<(?:\\.|[^\\<>\n])*)?/,
    /\]:[ \t]*(?:\n[ \t]*)?(?:<(?:\\.|[^\\<>\n])*|[^\s<>]*)/,
    /(?:https?:\/\/|www\.)(?:(?!\][([:])[^\s<>])*/,
  ]
    .map((part) => part.source)
    .join("|"),
  "gi",
);

/** Where a link's address that starts at `at` ends: at a space, an angle bracket, or a `)` with no `(` of its own. */
function addressEnd(markdown: string, at: number): number {
  let open = 0;
  let end = at;
  for (; end < markdown.length && !/[\s<>]/.test(markdown.charAt(end)); end++) {
    const char = markdown.charAt(end);
    if (char === "\\" && /\S/.test(markdown.charAt(end + 1))) end++;
    else if (char === "(") open++;
    else if (char === ")" && open-- === 0) break;
  }
  return end;
}

/**
 * Markdown with the first brace of `{{` and `{%` written as `&#123;`, which shows the same: Jekyll and Eleventy run them
 * as template tags, and Hugo runs `{{<` and `{{%`, before reading the Markdown, so what they make of an item's text
 * could be anything, or stop the site's build. That's so in code too, where the entity shows as it's written. In an
 * address it's `%7B`, which leads to the same place.
 */
export function markdownWithTemplatesAsText(markdown: string): string {
  const write = (text: string, brace: string) =>
    text.replace(TEMPLATE_START, (found, at: number) =>
      // A brace's own backslash goes, as it would escape what's written instead.
      found === "{" || (found === "\\{" && /[{%]/.test(text[at + 2] ?? "")) ? brace : found,
    );
  const addresses = new RegExp(ADDRESS);
  let addressed = "";
  let done = 0;
  for (let found = addresses.exec(markdown); found; found = addresses.exec(markdown)) {
    const start = found[0];
    if (start.startsWith("](") && !start.includes("<")) addresses.lastIndex = addressEnd(markdown, addresses.lastIndex);
    const address = markdown.slice(found.index, addresses.lastIndex);
    addressed += markdown.slice(done, found.index);
    // A backslash is part of a bare address, where in a link's it escapes what's after it.
    addressed += address.startsWith("]") ? write(address, "%7B") : address.replace(/\{(?=[{%])/g, "%7B");
    done = addresses.lastIndex;
  }
  addressed += markdown.slice(done);
  return write(addressed, "&#123;");
}

/**
 * Markdown with the HTML in it written as text: each piece of HTML is escaped (`&` and `<`), and the Markdown in a block
 * of it too, so a program that shows Markdown's HTML as HTML shows it as text, as `markdownToHtml` does.
 *
 * Programs here are the ones in wide use that read CommonMark, and kramdown, Jekyll's, which has rules of its own: it
 * takes `{: …}` as attributes, so its `{` is escaped, and a fence with more than one word after it as none, so where
 * there are tags only the first, the code's language, is kept.
 *
 * Code is left as it is only where every program would find the same code. Where they may not, after a backtick with no
 * other, one touching a bare address, in a fence that's never closed, in one with a line outside the list or quote it's
 * in, in one after a line that's a fence only to some programs, or in code that's only indented, a tag in it is escaped
 * too, though a program that does find code there shows the escape. How much of an indent makes code depends on what's
 * before it, which programs measure differently, so no indented code is taken for certain. Code over more than one line
 * is written on one, as it's shown.
 *
 * A block of HTML ends where a paragraph wouldn't, so once one is text, the lines after it can be read as part of it.
 * What's written is read again until no HTML is left in it.
 */
export function markdownWithHtmlAsText(markdown: string): string {
  // Every line break as the one looked for here, as Markdown reads a carriage return as one too.
  const lines = markdown.replace(/\r\n?/g, "\n");
  let text = lines;
  for (let pass = 0; pass < HTML_PASSES; pass++) {
    const written = withHtmlAsText(text);
    // With nothing to write as text, it keeps its own line breaks, but for one some programs don't count.
    if (written === text) return text === lines && !/\r(?!\n)/.test(markdown) ? markdown : text;
    text = written;
  }
  // Only text made to do so gets here. Every `<` that could open a tag goes, in code too.
  return withHtmlAsText(text) === text ? text : text.replace(/<(?=[a-z/!?])/gi, "&lt;");
}

/** One reading of `markdownWithHtmlAsText()`. */
function withHtmlAsText(markdown: string): string {
  /**
   * Whether a line outside code could be a fence in other programs, such as one the site reads as a definition's
   * address. They'd pair the fences after it differently, so code in one is outside it there, up to the Markdown's end.
   */
  let looseFence = hasUncertainFence(markdown);
  /** Whether it may hold math, `$$…$$`, which some programs read before code. */
  const math = markdown.includes("$$");
  if (math) looseFence = true;
  const tagged = markdown.search(TAG_START) >= 0;
  const marked = new Marked({ gfm: true, async: false });
  const top = marked.lexer(markdown);
  /** Whether this paragraph has had a backtick that programs may pair with others than its own, or may be a table. */
  let stray = false;
  /** Writes `source` from `from` on, which `tokens` are of: what's before it is only for telling what touches it. */
  const rewrite = (source: string, tokens: Token[], from = 0): string => {
    let written = "";
    let cursor = from;
    const container = source.search(CONTAINER_START);
    /** Whether what's at `at` is before any list, quote, or footnote, so every program reads its indent the same way. */
    const isPlain = (at: number) => container < 0 || at < container;
    /** Writes what's left up to `to`, which is in no token's text: markers, addresses, and definitions given twice. */
    const keep = (to: number, asText = tagsAsText) => {
      if (to <= cursor) return;
      const between = source.slice(cursor, to);
      if (between.split("\n").slice(1, -1).some(isBlank)) stray = false;
      if (between.includes("`")) stray = true;
      written += endAsText(asText(between), source, to);
      cursor = to;
    };
    let lineEnd = -1;
    let piped = false;
    let header = false;
    /** Notes, of the line `at` is in, whether it has a `|` and may be a table's header. `at` never goes back. */
    const readLine = (at: number) => {
      if (at < lineEnd) return;
      const start = source.lastIndexOf("\n", at - 1) + 1;
      const end = source.indexOf("\n", at);
      lineEnd = end < 0 ? source.length : end;
      const after = source.indexOf("\n", lineEnd + 1);
      const next = source.slice(lineEnd + 1, after < 0 ? source.length : after);
      piped = source.slice(start, lineEnd).includes("|");
      header = piped && next.includes("|") && TABLE_DELIMITER.test(next);
    };
    /**
     * Whether what's at `at` is in a line that may be a table's header where the site finds none, such as a heading: some
     * programs look for tables first, and a `|` cuts code in two.
     */
    const mayBeHeader = (at: number) => {
      readLine(at);
      return header;
    };
    /** Whether what's at `at` may be in a table's row, where some programs read backticks differently, escaped ones too. */
    const mayBeInRow = (at: number) => {
      readLine(at);
      return piped;
    };
    // Tokens don't say where they are, and inside a list or a quote their lines lose their indent and markers, so each
    // line of each token with no tokens inside it is found in turn after the last. Every one is found, text and escapes
    // included, so a piece of HTML is never taken for an earlier copy of its characters, such as an escaped one.
    // With `odd`, a backtick in it is one programs may pair with others, noted once the blank lines before it are passed.
    const find = (raw: string, write: (piece: string) => string, odd = false, certain = false) => {
      for (const line of raw.split("\n")) {
        const piece = line.trim();
        if (!piece) continue;
        const at = source.indexOf(piece, cursor);
        if (at < 0) continue;
        keep(at);
        cursor = at + piece.length;
        const text = certain ? write(piece) : endAsText(write(piece), source, cursor);
        written += text;
        // As it's written, since a fence in a block of HTML is escaped.
        if (!certain && FENCE_LINE.test(text)) looseFence = true;
        // As text, the line under a table's header starts a table in other programs, whose cells may cut code in two.
        if (odd && (piece.includes("`") || (piece.includes("|") && /^[|:\- \t]+$/.test(piece)))) stray = true;
      }
    };
    const isInside = (fence: string) => {
      const lines = fence.trim().split("\n");
      const at = source.indexOf(lines[0]?.trim() ?? "", cursor);
      return at >= 0 && !followsIndented(source, at) && (isPlain(at) || staysInside(source, at, lines.length));
    };
    /**
     * Whether this heading or list item ends a paragraph before it in every program, so no backtick is paired across it:
     * only where its line is indented no more than they all allow. After a quote or a list, one indented further may be
     * more of the paragraph.
     */
    const endsParagraph = (token: Token) => {
      const first = (token.raw.split("\n", 1)[0] ?? "").trim();
      const heading = token.type === "heading";
      if (!(heading ? /^#+[ \t]+[^\s#]/ : /^[-*+] +\S/).test(first)) return false;
      const at = source.indexOf(first, cursor);
      if (at < 0) return false;
      const lead = source.slice(source.lastIndexOf("\n", at - 1) + 1, at);
      // An item's text starts after its marker and a space. A heading with no text isn't one everywhere.
      return heading ? !lead : /^ {0,3}$/.test(lead) && !followsIndented(source, at + 2);
    };
    const walk = (list: Token[]) => {
      for (let index = 0; index < list.length; index++) {
        const token = list[index];
        if (!token) continue;
        const ends = (token.type === "heading" || token.type === "list_item") && endsParagraph(token);
        if (ends) stray = false;
        if (token.type === "heading") {
          walk((token as Tokens.Heading).tokens);
          if (ends) stray = false;
          continue;
        }
        if (token.type === "html") {
          const { block } = token as Tokens.HTML;
          find(token.raw, (piece) => escapeHtmlLine(block ? markdownAsText(piece) : piece));
        } else if (token.type === "codespan") {
          let started = false;
          let after = "";
          for (const line of token.raw.split("\n")) {
            const piece = line.trim();
            const at = piece ? source.indexOf(piece, cursor) : -1;
            if (at < 0) continue;
            // A line that starts as a block of HTML does would end the paragraph, and the code, in other programs.
            if (started) written += `${after} ${line.slice(0, line.length - line.trimStart().length)}`;
            else {
              keep(at);
              if (math || touchesAddress(source, at) || mayBeHeader(at) || isCutShort(token.raw, mayBeInRow(at)))
                stray = true;
            }
            started = true;
            written += stray ? tagsAsText(piece) : piece;
            after = line.slice(line.trimEnd().length);
            cursor = at + piece.length;
          }
        } else if (token.type === "escape" && token.raw === "\\<") {
          // Some programs take the backslash into a bare address before it, which leaves the `<` with none.
          const at = source.indexOf(token.raw, cursor);
          if (at < 0) continue;
          keep(at);
          written += touchesAddress(source, at) ? "&lt;" : token.raw;
          cursor = at + token.raw.length;
        } else if (token.type === "def") {
          const lines = definitionAsText(token.raw).split("\n");
          for (const [line, raw] of token.raw.split("\n").entries()) {
            const piece = raw.trim();
            const at = piece ? source.indexOf(piece, cursor) : -1;
            if (at < 0) continue;
            keep(at);
            written += lines[line]?.trim() ?? "";
            cursor = at + piece.length;
            if (piece.includes("`")) stray = true;
          }
        } else if (token.type === "link" && token.raw.search(TAG_START) === 0) {
          // An address in `<…>` that another program could read as a comment: `<!--a@example.com>`.
          find(token.raw, tagsAsText);
        } else if (token.type === "link" || token.type === "image") {
          // A bare autolink touching HTML (`<code>https://example.com</code>`) would swallow the escaped `&lt;` as
          // part of its address once the tag is written as text, so write it as an explicit link instead.
          const next = list[index + 1];
          if (
            token.type === "link" &&
            token.raw === token.text &&
            next?.type === "html" &&
            !(next as Tokens.HTML).block
          ) {
            const at = source.indexOf(token.raw, cursor);
            if (at >= 0 && source.startsWith(next.raw, at + token.raw.length)) {
              keep(at);
              const label = token.text.replace(/[\\[\]*_~`<]/g, "\\$&");
              const href = /[()]/.test(token.href) ? `<${token.href}>` : token.href;
              written += `[${label}](${href})`;
              cursor = at + token.raw.length;
              continue;
            }
          }
          // Its text may hold HTML, and its address may hold the characters of HTML after it, so the address is
          // passed over once the text has been read.
          const lines = token.raw.trim().split("\n");
          const start = source.indexOf(lines[0]?.trim() ?? "", cursor);
          walk(("tokens" in token && token.tokens) || []);
          const last = lines.at(-1)?.trim() ?? "";
          const end = start < 0 ? -1 : source.indexOf(last, start);
          if (end >= 0) keep(end + last.length, addressAsText);
        } else if (token.type === "list") walk((token as Tokens.List).items);
        else if (token.type === "table") {
          // A cell's tokens lose the `\` before an escaped `|`, so they can't be found as they're written: each row
          // is found as it is, and each of its cells read inline on its own with the document's reference links.
          for (const line of token.raw.split("\n")) {
            const row = line.trim();
            if (!row) continue;
            const at = source.indexOf(row, cursor);
            if (at < 0) continue;
            keep(at);
            let start = at;
            written += tableCells(row)
              .map((cell) => {
                const before = /^\s*/.exec(cell)?.[0] ?? "";
                const body = cell.slice(before.length);
                // Where a program finds no table, an address takes in the `|` after it, and what touches that, so a
                // cell is read with what's before it.
                const bodyStart = start + before.length;
                const lead = source.slice(Math.max(0, bodyStart - LONGEST_WORD), bodyStart);
                start += cell.length + 1;
                const cellLexer = new marked.Lexer({ gfm: true });
                cellLexer.tokens.links = top.links;
                return before + rewrite(lead + body, cellLexer.inlineTokens(body), lead.length);
              })
              .join("|");
            cursor = at + row.length;
          }
        } else if ("tokens" in token && token.tokens && token.type !== "code" && token.type !== "codespan")
          walk(token.tokens);
        else if (token.type === "code" && !looseFence && isClosedFence(token.raw) && isInside(token.raw)) {
          // Only the code's language is kept after its fence, which with more words is none in some programs.
          let first = tagged;
          const write = (piece: string) => {
            const written = first ? (/^(?:`+|~+)[ \t]*\S*/.exec(piece)?.[0] ?? piece) : piece;
            first = false;
            return written;
          };
          find(token.raw, write, false, true);
        } else {
          // Code here may be a paragraph's text in other programs. An escaped backtick is in no pair, unless a bare
          // address before it takes the backslash.
          const at = token.type === "escape" ? source.indexOf(token.raw, cursor) : -1;
          // A fence in code that's only indented is none in any program, where they all measure its indent the same way.
          const indented = token.type === "code" && token.codeBlockStyle === "indented" && isPlain(cursor);
          const odd = at < 0 || touchesAddress(source, at) || (token.raw === "\\`" && mayBeInRow(at));
          find(token.raw, tagsAsText, odd, indented);
        }
      }
    };
    walk(tokens);
    keep(source.length);
    return written;
  };
  return rewrite(markdown, top);
}
