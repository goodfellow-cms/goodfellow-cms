/**
 * HTML blocks made themselves, as they prepared a page: highlighted code and Markdown. A block keeps what it made in
 * its props, which Puck saves with the page, so a page's file can hold any HTML there. Blocks render only HTML this
 * runtime made, kept here by its text, and otherwise make it again or show the text, so what a page's file says
 * never reaches the page as HTML. Preparing a page rewrites HTML's links and base path after blocks made it, so
 * whatever rewrites HTML marks what it gives back where what it was given was marked (`madeFrom()`). Kept on
 * `globalThis`, since a build can load core more than once, and only the latest `MAX_MADE_LENGTH` characters of it,
 * since a server prepares pages for as long as it runs: far more than a page makes, which is only kept from preparing
 * it to rendering it. A block whose HTML ran out of the set shows its text instead, until it makes it again.
 */

const MADE = Symbol.for("goodfellow.madeHtml");
/** How many characters of HTML the set keeps at most: about 16 MB. */
export const MAX_MADE_LENGTH = 8_000_000;

interface Made {
  all: Set<string>;
  /** The length of everything in `all`. */
  length: number;
}

function made(): Made {
  const global = globalThis as { [MADE]?: Made };
  global[MADE] ??= { all: new Set(), length: 0 };
  return global[MADE];
}

/** Marks HTML a block made as its own to render, and returns it. */
export function madeHere(html: string): string {
  const kept = made();
  if (kept.all.delete(html)) kept.length -= html.length;
  kept.all.add(html);
  kept.length += html.length;
  // The oldest go first, but never what was just made.
  for (const oldest of kept.all) {
    if (kept.length <= MAX_MADE_LENGTH || oldest === html) break;
    kept.all.delete(oldest);
    kept.length -= oldest.length;
  }
  return html;
}

/** Whether `html` is HTML a block made in this runtime, rather than whatever a page's file says. */
export function wasMadeHere(html: unknown): html is string {
  return typeof html === "string" && made().all.has(html);
}

/** `rewritten`, marked as made here where `original` was: for code that rewrites HTML blocks made. */
export function madeFrom(original: string, rewritten: string): string {
  return rewritten !== original && wasMadeHere(original) ? madeHere(rewritten) : rewritten;
}
