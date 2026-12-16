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
 */
export function withoutCssComments(css: string): string {
  let result = "";
  let from = 0;
  let at = 0;
  while (at < css.length) {
    const char = css.charAt(at);
    if (char === '"' || char === "'") {
      at += 1;
      while (at < css.length) {
        const inside = css.charAt(at);
        if (inside === char) {
          at += 1;
          break;
        }
        if (inside === "\n" || inside === "\r" || inside === "\f") break;
        // An escaped line break carries the string on to the next line, a CR LF pair being one.
        at += inside === "\\" ? (css.startsWith("\r\n", at + 1) ? 3 : 2) : 1;
      }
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
      if (css.charAt(end) === "(" && name.length <= 27 && cssUnescaped(name).toLowerCase() === "url") {
        at = unquotedUrlEnd(css, end + 1) ?? at;
      }
      continue;
    }
    if (char === "/" && css.charAt(at + 1) === "*") {
      const end = css.indexOf("*/", at + 2);
      if (end === -1) break;
      result += `${css.slice(from, at)} `;
      from = end + 2;
      at = from;
      continue;
    }
    at += 1;
  }
  return result + css.slice(from);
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
 * Where an unquoted `url(` that `from` is just inside ends: after its `)`, as browsers read it, passing over
 * escapes; `undefined` where its address is quoted, which is a string read as any other.
 */
function unquotedUrlEnd(css: string, from: number): number | undefined {
  let at = from;
  while (/[ \t\n\r\f]/.test(css.charAt(at))) at += 1;
  const first = css.charAt(at);
  if (first === '"' || first === "'") return undefined;
  while (at < css.length && css.charAt(at) !== ")") at += css.charAt(at) === "\\" ? 2 : 1;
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
