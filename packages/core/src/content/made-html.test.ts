import { describe, expect, it } from "vitest";
import { madeFrom, madeHere, wasMadeHere } from "./made-html.js";

describe("madeHere", () => {
  it("marks HTML made here, and what rewriting it gives, but never other text", () => {
    const html = madeHere('<a href="/docs">Docs</a>');
    expect(wasMadeHere(html)).toBe(true);
    expect(wasMadeHere('<a href="/other">Other</a>')).toBe(false);
    expect(wasMadeHere(madeFrom(html, '<a href="/site/docs/">Docs</a>'))).toBe(true);
    expect(wasMadeHere(madeFrom('<img src="x">', '<img src="/site/x">'))).toBe(false);
  });
});
