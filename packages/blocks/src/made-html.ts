/** Where blocks keep the HTML they made: see `madeHere()` in core. */
export { madeHere, wasMadeHere } from "@goodfellow-cms/core";

/** Text as HTML. */
export function escapedHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}
