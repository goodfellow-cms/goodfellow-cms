import { describe, expect, it } from "vitest";
import { MAX_REMEMBERED, remember } from "./worker.js";

describe("remember", () => {
  it("forgets what it remembered longest ago past its limit", () => {
    const map = new Map<number, number>();
    for (let key = 0; key < MAX_REMEMBERED + 5; key++) remember(map, key, key);
    expect(map.size).toBe(MAX_REMEMBERED);
    expect(map.has(0)).toBe(false);
    expect(map.has(MAX_REMEMBERED + 4)).toBe(true);
  });
});
