/**
 * CSS without its comments, as browsers read them: a `/*` in a string
 * (`content: "/*"`) or an unquoted `url(…)` (to its `)`, however `url` is
 * spelled with escapes, as `u\72l(`, but never after `#` or `@`, which make
 * the name a token of its own) starts none, and a string, which ends at
 * its quote or at a line break, passes over an escaped character whole.
 * Reading goes forwards only, searching on from each comment's start, so a
 * comment that never ends can't make the time it takes grow with the square
 * of the CSS's length. One that never ends stays, so what it names is still
 * listed. Each comment leaves a space, since CSS reads one as a break between
 * names, so `no-repeat` and a `url(` with only a comment between them are two.
 * With `urls` false, CSS is read as Tailwind's parser reads it: a `/*` in an
 * unquoted `url(` starts a comment too, since it doesn't know `url()`, and a
 * comment leaves nothing, so `@pl` and `ugin` with one between them read
 * as `@plugin`.
 */
export function withoutCssComments(css: string, urls = true): string {
  let result = "";
  let from = 0;
  let at = 0;
  const closes: UrlCloses = { from: 0, at: -1 };
  const unclosed: Record<'"' | "'", number> = { '"': -1, "'": -1 };
  while (at < css.length) {
    const char = css.charAt(at);
    if (char === '"' || char === "'") {
      at = stringEnd(css, at, !urls, unclosed);
      continue;
    }
    // A hash (`#url`) or at-keyword (`@url`) is one token with its name, never a `url(`, so it's passed over whole.
    if ((char === "#" || char === "@") && at + 1 < css.length) {
      at = Math.max(nameEnd(css, at + 1), at + 1);
      continue;
    }
    if (char === "\\" || isNameChar(char)) {
      const end = nameEnd(css, at);
      if (end === at) {
        at += 2;
        continue;
      }
      const name = css.slice(at, end);
      at = end;
      // Only `url`, at most 3 characters with up to 8 for each escape, is worth reading.
      if (urls && css.charAt(end) === "(" && name.length <= 27 && cssUnescaped(name).toLowerCase() === "url") {
        at = unquotedUrlEnd(css, end + 1, closes) ?? at;
      }
      continue;
    }
    if (char === "/" && css.charAt(at + 1) === "*") {
      const end = urls ? css.indexOf("*/", at + 2) : tailwindCommentEnd(css, at + 2);
      if (end === -1) break;
      result += `${css.slice(from, at)}${urls ? " " : ""}`;
      from = end + 2;
      at = from;
      continue;
    }
    at += 1;
  }
  return result + css.slice(from);
}

// Where a comment starting just before `from` ends as Tailwind's parser reads it: a backslash skips the next
// character, so `\*/` stays inside the comment while `\\*/` closes it.
function tailwindCommentEnd(css: string, from: number): number {
  for (let at = from; at < css.length; at += 1) {
    const char = css.charAt(at);
    if (char === "\\") {
      at += 1;
      continue;
    }
    if (char === "*" && css.charAt(at + 1) === "/") return at;
  }
  return -1;
}

/**
 * A character a CSS name may have: letters, digits, `_`, `-`, and anything outside ASCII, NUL among them, since CSS
 * reads it as U+FFFD before anything else (CSS Syntax §3.3), so `<NUL>url(` is one function's name, never a url(.
 */
const NAME_CHAR = /[a-zA-Z0-9_\-\u0080-\uffff]/;
const isNameChar = (char: string) => char === "\u0000" || NAME_CHAR.test(char);

/** Where the name (an identifier, with its escapes) starting at `at` ends, or `at` where an escape there isn't one. */
function nameEnd(css: string, at: number): number {
  const hex = /[0-9a-f]{1,6}/iy;
  let end = at;
  while (end < css.length) {
    const char = css.charAt(end);
    if (char === "\\") {
      const next = css.charAt(end + 1);
      // A backslash before a line break, or at the end, escapes nothing.
      if (next === "" || next === "\n" || next === "\r" || next === "\f") break;
      hex.lastIndex = end + 1;
      if (!hex.test(css)) {
        end += 2;
        continue;
      }
      end = hex.lastIndex;
      if (css.startsWith("\r\n", end)) end += 2;
      else if (/[ \t\n\r\f]/.test(css.charAt(end))) end += 1;
      continue;
    }
    if (!isNameChar(char)) break;
    end += 1;
  }
  return end;
}

/**
 * The last `)` an unquoted `url(` was read to (`at`, or CSS's length where there was none), and where that reading
 * started (`from`). A later `url(` starting between them ends at the same place, since a `url(` and the spaces after
 * it can't start inside an escape, so it isn't read again: with many `url(`s and no `)`, each would otherwise read on
 * to the end, taking time that grows with the square of the CSS's length.
 */
interface UrlCloses {
  from: number;
  at: number;
}

/**
 * Where an unquoted `url(` that `from` is just inside ends: after its `)`, as browsers read it, passing over
 * escapes; `undefined` where its address is quoted, which is a string read as any other. `closes` keeps where the
 * last one ended, for one reading of the same CSS.
 */
function unquotedUrlEnd(css: string, from: number, closes: UrlCloses): number | undefined {
  let at = from;
  while (/[ \t\n\r\f]/.test(css.charAt(at))) at += 1;
  const first = css.charAt(at);
  if (first === '"' || first === "'") return undefined;
  if (at >= closes.from && at <= closes.at) return closes.at + 1;
  const start = at;
  while (at < css.length && css.charAt(at) !== ")") at += css.charAt(at) === "\\" ? 2 : 1;
  closes.from = start;
  closes.at = at;
  return at + 1;
}

/** What an escape may not be written out as, since it would end a string or a `url(` early, or start another escape. */
const KEPT_ESCAPED = /["'()\\\s]/;

/**
 * CSS with the escapes that spell names written out, as browsers read them:
 * a code point in hex (`\69`, `\000069 `, taking one space after it) and a
 * backslash before any other letter, so `@\69mport` and `u\72l(` read as
 * `@import` and `url(`. Escapes of anything else (`\"`, `\)`, `\\`) stay as
 * they are, and hex ones that spell a quote, parenthesis, backslash or space
 * stay escaped, written with six digits.
 */
export function withCssEscapesWritten(css: string): string {
  return css.replace(CSS_ESCAPE, (whole, hex: string | undefined, letter: string | undefined) => {
    if (letter) return letter;
    if (!hex) return whole;
    const char = codePoint(hex);
    if (!KEPT_ESCAPED.test(char)) return char;
    // Six digits, CSS's most, so a letter or digit written out after it can't join it, keeping its space.
    return `\\${hex.padStart(6, "0")}${whole.slice(hex.length + 1)}`;
  });
}

/** A value with every escape written out, such as an address as browsers read it from CSS. */
export function cssUnescaped(value: string): string {
  return value.replace(CSS_ESCAPE, (_whole, hex: string | undefined, letter: string | undefined, other: string) =>
    hex ? codePoint(hex) : (letter ?? other),
  );
}

/** One of CSS's escapes: a code point in hex with the space after it, a letter, or any other character. */
const CSS_ESCAPE = /\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\r\n\f])?|([g-z])|([\s\S]))/gi;

/** The character a hex escape names, or U+FFFD for one CSS reads as none. */
function codePoint(hex: string): string {
  const code = Number.parseInt(hex, 16);
  return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "�" : String.fromCodePoint(code);
}

/**
 * Whether the character before `at` in CSS continues a name (a letter, digit, `-`, `_`, or any non-ASCII character),
 * so that a `url(` starting at `at` is the end of a longer function's name, such as `xurl(`, which loads nothing and
 * whose parentheses hold CSS like any other function's.
 */
export function continuesCssName(text: string, at: number): boolean {
  return at > 0 && /[\w\u0080-\uffff-]/.test(text.charAt(at - 1));
}

/**
 * The strings `image-set()` (and `-webkit-image-set()`) loads, which it reads
 * as addresses without a `url(`. Strings inside its own functions, such as
 * `type("image/avif")`, aren't addresses, and `url()`s are read elsewhere;
 * one nested in another function, or in another `image-set()`, is read too.
 * It reads the CSS once, as browsers' tokens do: a string (which ends at its
 * quote or at a line break) or an escape is passed over whole, so
 * `content: "image-set("` opens nothing, an unquoted `url(…)` is one token to
 * its `)`, quotes and all, and an escaped parenthesis, as in `url(a\(b)`,
 * opens and closes nothing. A `url(` at the end of a longer name, as in
 * `xurl(`, isn't one (`continuesCssName()`). Reading never goes back, and a pattern is tried
 * only at a letter that could start one, so the time it takes grows with the
 * CSS's length alone.
 */
export function cssImageSetStrings(text: string): string[] {
  const values: string[] = [];
  const imageSet = /image-set\(/iy;
  // The lookahead takes the spaces too, or `url( "…")` would read as unquoted after none of them. CSS's whitespace is
  // only these five, so a non-breaking space starts an unquoted address, as browsers read it.
  const url = /url\((?![ \t\r\n\f]*["'])[ \t\r\n\f]*/iy;
  /**
   * Where the string starting at `at` ends: after its closing quote, or at a
   * line break that isn't escaped, which ends a string in CSS too.
   */
  const stringEnd = (at: number) => {
    const quote = text.charAt(at);
    let end = at + 1;
    while (end < text.length) {
      const char = text.charAt(end);
      if (char === quote) return end + 1;
      if (char === "\n" || char === "\r" || char === "\f") return end;
      // An escaped line break continues the string, and CSS reads "\r\n" as one.
      end += char === "\\" ? (text.startsWith("\r\n", end + 1) ? 3 : 2) : 1;
    }
    return end;
  };
  /** Where `pattern` matches at `at`, the position after it, or `undefined`. */
  const matchAt = (pattern: RegExp, at: number) => {
    pattern.lastIndex = at;
    return pattern.test(text) ? pattern.lastIndex : undefined;
  };
  // For each parenthesis open, whether `image-set(` opened it, so its strings are addresses.
  const open: boolean[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    if (char === '"' || char === "'") {
      const end = stringEnd(at);
      if (open.at(-1) === true) values.push(text.slice(at + 1, text.charAt(end - 1) === char ? end - 1 : end));
      at = end;
      continue;
    }
    if (char === "\\") {
      at += 2;
      continue;
    }
    const letter = char.toLowerCase();
    const afterUrl = letter === "u" && !continuesCssName(text, at) ? matchAt(url, at) : undefined;
    if (afterUrl !== undefined) {
      // An unquoted address is one token to its ")".
      let end = afterUrl;
      while (end < text.length && text.charAt(end) !== ")") end += text.charAt(end) === "\\" ? 2 : 1;
      at = end + 1;
      continue;
    }
    const afterImageSet = letter === "i" ? matchAt(imageSet, at) : undefined;
    if (afterImageSet !== undefined) {
      open.push(true);
      at = afterImageSet;
      continue;
    }
    if (char === "(") open.push(false);
    else if (char === ")") open.pop();
    at += 1;
  }
  return values;
}

/**
 * At-rules that make Tailwind load a file while it compiles the site's
 * stylesheet: `@plugin` and `@config` run a JavaScript file in the build,
 * `@import` and `@reference` read another stylesheet (which may hold either),
 * and `@source` and `@tailwind` read other files for class names. Custom CSS
 * is content, which writers who can't change the site's code may write, so
 * none of them may come from it.
 */
const BUILD_AT_RULES = new Set(["plugin", "config", "import", "reference", "source", "tailwind"]);

/**
 * Whether `@import`'s address, as written from `start` to `end` in the CSS,
 * is one Tailwind passes on to browsers rather than reading itself: it leaves
 * only addresses starting `http://` or `https://` (in lower case, with no
 * escapes, which it doesn't read) alone, so anything else is a file it would
 * load. `slashes` keeps where the last backslash search started and what it
 * found (`at`, or -1 for none), for one reading of the same CSS, so addresses
 * that run on to the end of a `url(` with no `)` aren't searched again.
 */
function passedOnImport(text: string, [start, end]: [number, number], slashes: UrlCloses): boolean {
  const web = /https?:\/\//y;
  web.lastIndex = start;
  if (!web.test(text) || web.lastIndex > end) return false;
  if (!(start >= slashes.from && (slashes.at === -1 || start <= slashes.at))) {
    slashes.from = start;
    slashes.at = text.indexOf("\\", start);
  }
  return slashes.at === -1 || slashes.at >= end;
}

/**
 * Where the address `@import` names starts and ends, read from just after its
 * name: the string, or the `url()`'s address, quoted or not, or `undefined`
 * where it names neither.
 */
function importAddress(text: string, from: number, closes: UrlCloses): [number, number] | undefined {
  let at = from;
  while (/[ \t\n\r\f]/.test(text.charAt(at))) at += 1;
  const quoted = (start: number) => {
    const quote = text.charAt(start);
    if (quote !== '"' && quote !== "'") return undefined;
    let end = start + 1;
    while (end < text.length && text.charAt(end) !== quote && !/[\n\r\f]/.test(text.charAt(end))) {
      end += text.charAt(end) === "\\" ? 2 : 1;
    }
    return [start + 1, end] as [number, number];
  };
  const string = quoted(at);
  if (string !== undefined) return string;
  const end = nameEnd(text, at);
  if (text.charAt(end) !== "(" || cssUnescaped(text.slice(at, end)).toLowerCase() !== "url") return undefined;
  at = end + 1;
  while (/[ \t\n\r\f]/.test(text.charAt(at))) at += 1;
  const inUrl = quoted(at);
  if (inUrl !== undefined) return inUrl;
  const close = unquotedUrlEnd(text, at, closes) ?? at;
  return [at, Math.max(close - 1, at)];
}

/**
 * The at-rules in custom CSS that would make Tailwind load a file in the
 * site's build (`BUILD_AT_RULES`), such as `@plugin`, which runs one: each
 * once, with its `@`, in the order found. An `@import` of an `http://` or
 * `https://` address is left out, since Tailwind leaves it to browsers.
 * Names are read as browsers and Tailwind could read them, whatever their
 * case or escapes (`@PLUGIN`, `@\70lugin`), but never inside a comment, a
 * string or an unquoted `url()` that holds only an address. Tailwind reads an
 * unquoted `url()` like any other text, so one holding anything that could end
 * a declaration or a rule or start a string there (`; { }`, quotes, `\`) is
 * read through. Comments are taken out both as browsers read them and as
 * Tailwind does, where a `/*` in an unquoted `url(` starts one and a comment
 * leaves nothing, joining `@pl` and `ugin` with one between them into
 * `@plugin`, and what either reading finds is listed. Reading goes forwards only.
 */
export function customCssBuildRules(css: string): string[] {
  const found = buildRulesIn(withoutCssComments(css), false);
  for (const rule of buildRulesIn(withoutCssComments(css, false), true)) if (!found.includes(rule)) found.push(rule);
  return found;
}

/**
 * Where a quoted string starting at `from` ends: after its closing quote, or at a line break / EOF in browsers.
 * In Tailwind's parser (`tailwind` true), an unterminated string doesn't swallow the rest of the stylesheet, so
 * scanning resumes right after the opening quote; `unclosed` avoids quadratic rescanning on repeated quotes.
 */
function stringEnd(css: string, from: number, tailwind: boolean, unclosed: Record<'"' | "'", number>): number {
  const quote = css.charAt(from) as '"' | "'";
  if (tailwind && from < unclosed[quote]) return from + 1;
  let at = from + 1;
  while (at < css.length) {
    const inside = css.charAt(at);
    if (inside === quote) return at + 1;
    if (inside === "\n" || (!tailwind && (inside === "\r" || inside === "\f"))) break;
    // An escaped line break carries the string on to the next line, a CR LF pair being one.
    at += inside === "\\" ? (css.startsWith("\r\n", at + 1) ? 3 : 2) : 1;
  }
  if (!tailwind) return at;
  unclosed[quote] = at;
  return from + 1;
}

/** The build at-rules `customCssBuildRules()` finds in CSS whose comments are already taken out. */
function buildRulesIn(text: string, tailwind: boolean): string[] {
  const found: string[] = [];
  const closes: UrlCloses = { from: 0, at: -1 };
  const slashes: UrlCloses = { from: Number.POSITIVE_INFINITY, at: -1 };
  const unclosed: Record<'"' | "'", number> = { '"': -1, "'": -1 };
  const syntax = /[;{}"'\\]/g;
  let syntaxAt = -1;
  const nextSyntax = (from: number): number => {
    if (syntaxAt >= from) return syntaxAt;
    syntax.lastIndex = from;
    const match = syntax.exec(text);
    syntaxAt = match ? match.index : text.length;
    return syntaxAt;
  };
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    if (char === '"' || char === "'") {
      at = stringEnd(text, at, tailwind, unclosed);
      continue;
    }
    if (char === "@") {
      const end = nameEnd(text, at + 1);
      const name = cssUnescaped(text.slice(at + 1, end)).toLowerCase();
      at = Math.max(end, at + 1);
      if (!BUILD_AT_RULES.has(name)) continue;
      if (name === "import") {
        const address = importAddress(text, at, closes);
        if (address !== undefined && passedOnImport(text, address, slashes)) continue;
      }
      if (!found.includes(`@${name}`)) found.push(`@${name}`);
      continue;
    }
    if (char === "\\" || isNameChar(char)) {
      const end = nameEnd(text, at);
      if (end === at) {
        at += 2;
        continue;
      }
      const name = text.slice(at, end);
      at = end;
      if (text.charAt(end) === "(" && name.length <= 27 && cssUnescaped(name).toLowerCase() === "url") {
        const close = unquotedUrlEnd(text, end + 1, closes);
        // Skipped only where Tailwind, which doesn't know url(), would read nothing in it but the address.
        const limit = close !== undefined && text.charAt(close - 1) === ")" ? close - 1 : close;
        if (close !== undefined && limit !== undefined && nextSyntax(end + 1) >= limit) at = close;
      }
      continue;
    }
    at += 1;
  }
  return found;
}

/**
 * Why a build stops for the site's custom CSS (`customCssBuildRules()`), or
 * `undefined` where it can go on: rules there that load files would let
 * whoever writes content run code in the build, with its secrets.
 */
export function customCssBuildProblem(css: string): string | undefined {
  const rules = customCssBuildRules(css);
  if (rules.length === 0) return undefined;
  const named = rules.length <= 2 ? rules.join(" and ") : `${rules.slice(0, -1).join(", ")}, and ${rules.at(-1) ?? ""}`;
  const them = rules.length === 1 ? "it" : "them";
  return `The site's custom CSS (content/styles/custom.css) uses ${named}, which the build doesn't load from content, since whoever writes content could load code into the build with ${them}. Move ${them} into the site's own stylesheet, or take ${them} out of Custom CSS in the admin panel's Site settings.`;
}
