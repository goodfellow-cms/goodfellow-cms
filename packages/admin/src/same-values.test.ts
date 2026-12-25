import { describe, expect, it } from "vitest";
import { sameValues } from "./same-values.js";

describe("sameValues", () => {
  it("tells changes from ones that were undone, whatever order they happened in", () => {
    const limits = { pages: ["/", "/news"], collections: [], media: true };
    expect(sameValues(limits, { media: true, collections: [], pages: ["/news", "/"], menus: undefined })).toBe(true);
    expect(sameValues(limits, { ...limits, pages: ["/news"] })).toBe(false);
    expect(sameValues(limits, { ...limits, languages: [] })).toBe(false);
    expect(sameValues({ x: 30, y: 60 }, { y: 60, x: 30 })).toBe(true);
    expect(sameValues({ x: 30, y: 60 }, { x: 60, y: 30 })).toBe(false);
    expect(sameValues(undefined, { x: 30, y: 60 })).toBe(false);
    expect(sameValues(["a,b"], ["a", "b"])).toBe(false);
  });
});
