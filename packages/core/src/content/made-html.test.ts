import { describe, expect, it } from "vitest";
import { MAX_MADE_LENGTH, madeFrom, madeHere, wasMadeHere } from "./made-html.js";

describe("madeHere", () => {
  it("marks HTML made here, and what rewriting it gives, but never other text", () => {
    const html = madeHere('<a href="/docs">Docs</a>');
    expect(wasMadeHere(html)).toBe(true);
    expect(wasMadeHere('<a href="/other">Other</a>')).toBe(false);
    expect(wasMadeHere(madeFrom(html, '<a href="/site/docs/">Docs</a>'))).toBe(true);
    expect(wasMadeHere(madeFrom('<img src="x">', '<img src="/site/x">'))).toBe(false);
  });

  it("keeps only the latest MAX_MADE_LENGTH characters, so a server's memory doesn't grow with every page", () => {
    const half = (name: string) => madeHere(`<pre>${name}${"x".repeat(MAX_MADE_LENGTH / 2 - 20)}</pre>`);
    const [first, second, third] = [half("first"), half("second"), half("third")];
    expect(wasMadeHere(first)).toBe(false);
    expect(wasMadeHere(second)).toBe(true);
    expect(wasMadeHere(third)).toBe(true);
    // What's just made is kept, however long.
    const long = madeHere(`<pre>${"y".repeat(MAX_MADE_LENGTH + 1)}</pre>`);
    expect(wasMadeHere(long)).toBe(true);
    expect(wasMadeHere(third)).toBe(false);
  });
});
