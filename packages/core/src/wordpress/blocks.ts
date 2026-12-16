/**
 * WordPress's blocks as they're saved: HTML with comments around each block,
 * `<!-- wp:image {"id":12} -->…<!-- /wp:image -->`, or `<!-- wp:spacer /-->`
 * for one with no HTML. WordPress's own parser is GPL-licensed, so this is a
 * parser of its own for the same format.
 */

/** One block, with the blocks inside it. */
export interface WordPressBlock {
  /** Its name with its namespace, such as `core/paragraph`; `core/freeform` for HTML between blocks. */
  name: string;
  attrs: Record<string, unknown>;
  innerBlocks: WordPressBlock[];
  /** Its own HTML, without its inner blocks'. */
  innerHTML: string;
  /** Its HTML in pieces, with `null` where each inner block goes. */
  innerContent: Array<string | null>;
}

/** A block comment's start, after `<!--` and spaces: `/` for a closer, the block's name, then spaces. */
const DELIMITER_START = /(\/)?wp:([a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*)?)\s+/y;

interface Delimiter {
  index: number;
  length: number;
  closer: boolean;
  name: string;
  attrs: string | undefined;
  selfClosing: boolean;
}

/**
 * The block comments in content, in order: `<!-- wp:name {attributes} /-->`.
 * Each ends at the first `-->` after it, as HTML comments do. It walks the
 * content once, since a pattern that looks for the comment's end from every
 * `<!--` takes time that grows with the square of the content's length when
 * one never ends.
 */
function* delimiters(content: string): Generator<Delimiter> {
  let close = -1;
  // Where the spaces before `close`, and before a `/` just before it, start: every `<!--` before one `-->` ends there,
  // so they're found once for it rather than again for each.
  let trimmed = -1;
  let trimmedSelfClosing = -1;
  const spacesFrom = (end: number) => {
    let at = end;
    while (at > 0 && /\s/.test(content.charAt(at - 1))) at--;
    return at;
  };
  for (let open = content.indexOf("<!--"); open !== -1; open = content.indexOf("<!--", open + 1)) {
    if (close < open + 4) {
      close = content.indexOf("-->", open + 4);
      if (close === -1) return;
      trimmed = spacesFrom(close);
      trimmedSelfClosing = content.charAt(close - 1) === "/" ? spacesFrom(close - 1) : -1;
    }
    let name = open + 4;
    while (name < close && /\s/.test(content.charAt(name))) name++;
    if (name === open + 4) continue;
    DELIMITER_START.lastIndex = name;
    const start = DELIMITER_START.exec(content);
    const after = DELIMITER_START.lastIndex;
    if (!start || after > close) continue;
    // What's left before `-->`: nothing, `/`, or the attributes as JSON and spaces, then perhaps `/`.
    const selfClosing = close > after && content.charAt(close - 1) === "/";
    const end = selfClosing ? close - 1 : close;
    let attrs: string | undefined;
    if (end > after) {
      const json = Math.max(after, selfClosing ? trimmedSelfClosing : trimmed);
      if (json === end || content.charAt(after) !== "{" || content.charAt(json - 1) !== "}") continue;
      attrs = content.slice(after, end);
    }
    yield {
      index: open,
      length: close + 3 - open,
      closer: Boolean(start[1]),
      name: start[2] ?? "",
      attrs,
      selfClosing,
    };
    open = close + 2;
  }
}

/** Whether content has block comments, as content saved by the block editor does. */
export function hasBlocks(content: string): boolean {
  return /<!--\s+wp:[a-z]/.test(content);
}

function fullName(name: string): string {
  return name.includes("/") ? name : `core/${name}`;
}

function parseAttrs(text: string | undefined): Record<string, unknown> {
  const json = text?.trim();
  if (!json?.startsWith("{")) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function freeform(html: string): WordPressBlock {
  return { name: "core/freeform", attrs: {}, innerBlocks: [], innerHTML: html, innerContent: [html] };
}

/**
 * Parses saved block content into blocks. HTML outside any block, such as a
 * classic post's, becomes `core/freeform` blocks; whitespace between blocks is
 * left out. A block that's never closed ends where its parent does.
 */
export function parseBlocks(content: string): WordPressBlock[] {
  const top: WordPressBlock[] = [];
  const stack: WordPressBlock[] = [];
  // How many blocks of each name are open, so a closer for one that isn't doesn't look through them all.
  const opened = new Map<string, number>();
  let last = 0;

  const addHtml = (html: string) => {
    const parent = stack.at(-1);
    if (parent) {
      parent.innerHTML += html;
      const previous = parent.innerContent.at(-1);
      if (typeof previous === "string") parent.innerContent[parent.innerContent.length - 1] = previous + html;
      else parent.innerContent.push(html);
    } else if (html.trim()) {
      top.push(freeform(html));
    }
  };
  const addBlock = (block: WordPressBlock) => {
    const parent = stack.at(-1);
    if (parent) {
      parent.innerBlocks.push(block);
      parent.innerContent.push(null);
    } else {
      top.push(block);
    }
  };

  for (const { index, length, closer, name: rawName, attrs, selfClosing } of delimiters(content)) {
    const name = fullName(rawName);
    addHtml(content.slice(last, index));
    last = index + length;
    if (closer) {
      // Close back to the block it names, closing any left open inside it.
      if (!opened.get(name)) continue;
      let at = stack.length - 1;
      while (stack[at]?.name !== name) at--;
      while (stack.length > at) {
        const block = stack.pop();
        if (block) {
          opened.set(block.name, (opened.get(block.name) ?? 1) - 1);
          addBlock(block);
        }
      }
      continue;
    }
    const block: WordPressBlock = { name, attrs: parseAttrs(attrs), innerBlocks: [], innerHTML: "", innerContent: [] };
    if (selfClosing) addBlock(block);
    else {
      stack.push(block);
      opened.set(name, (opened.get(name) ?? 0) + 1);
    }
  }
  addHtml(content.slice(last));
  while (stack.length > 0) {
    const block = stack.pop();
    if (block) addBlock(block);
  }
  return top;
}

/** A block's whole HTML, with its inner blocks' put back where they go. */
export function blockHtml(block: WordPressBlock): string {
  let inner = 0;
  return block.innerContent
    .map((piece) => {
      if (piece !== null) return piece;
      const nested = block.innerBlocks[inner++];
      return nested ? blockHtml(nested) : "";
    })
    .join("");
}
