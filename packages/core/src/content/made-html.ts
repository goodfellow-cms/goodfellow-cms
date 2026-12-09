/**
 * HTML blocks made themselves, as they prepared a page: highlighted code and Markdown. A block keeps what it made in
 * its props, which Puck saves with the page, so a page's file can hold any HTML there. Blocks render only HTML this
 * runtime made, kept here by its text, and otherwise make it again or show the text, so what a page's file says
 * never reaches the page as HTML. Preparing a page rewrites HTML's links and base path after blocks made it, so
 * whatever rewrites HTML marks what it gives back where what it was given was marked (`madeFrom()`). Kept on
 * `globalThis`, since a build can load core more than once, and only the latest `MAX_MADE`, which pages prepared one
 * at a time never come near.
 */

const MADE = Symbol.for("goodfellow.madeHtml");
const MAX_MADE = 10_000;

function made(): Set<string> {
  const global = globalThis as { [MADE]?: Set<string> };
  global[MADE] ??= new Set();
  return global[MADE];
}

/** Marks HTML a block made as its own to render, and returns it. */
export function madeHere(html: string): string {
  const all = made();
  all.delete(html);
  all.add(html);
  if (all.size > MAX_MADE) {
    const oldest = all.values().next().value;
    if (oldest !== undefined) all.delete(oldest);
  }
  return html;
}

/** Whether `html` is HTML a block made in this runtime, rather than whatever a page's file says. */
export function wasMadeHere(html: unknown): html is string {
  return typeof html === "string" && made().has(html);
}

/** `rewritten`, marked as made here where `original` was: for code that rewrites HTML blocks made. */
export function madeFrom(original: string, rewritten: string): string {
  return rewritten !== original && wasMadeHere(original) ? madeHere(rewritten) : rewritten;
}
