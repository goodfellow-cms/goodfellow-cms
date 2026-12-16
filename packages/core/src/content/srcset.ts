import { trimChars } from "../trim.js";

/**
 * The addresses a `srcset` lists, read as HTML's own parsing does: each candidate's address is what's before the
 * next whitespace, which may hold commas (`a,b 1x`), less any commas it ends with, and its descriptors run to the
 * next comma outside parentheses, which don't nest.
 */
export function srcsetAddresses(value: string): string[] {
  const addresses: string[] = [];
  const space = (char: string) => " \t\n\f\r".includes(char);
  let at = 0;
  while (at < value.length) {
    while (at < value.length && (space(value.charAt(at)) || value.charAt(at) === ",")) at += 1;
    if (at >= value.length) break;
    const start = at;
    while (at < value.length && !space(value.charAt(at))) at += 1;
    let address = value.slice(start, at);
    if (address.endsWith(",")) {
      address = trimChars(address, ",", { start: false });
    } else {
      // HTML doesn't nest parentheses here: the first `)` ends them, however many `(` came before.
      let inParentheses = false;
      for (; at < value.length; at += 1) {
        const char = value.charAt(at);
        if (char === "(") inParentheses = true;
        else if (char === ")") inParentheses = false;
        else if (char === "," && !inParentheses) break;
      }
    }
    if (address !== "") addresses.push(address);
  }
  return addresses;
}
