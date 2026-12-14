import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("styles.css", () => {
  it("keeps right-aligned text's shorter lines against the right edge", () => {
    const capped = /\.gf-prose :where\(([^)]+)\) \{\s*max-width:/.exec(css)?.[1];
    expect(capped).toBeDefined();
    const right = new RegExp(`\\.gf-prose\\.text-right :where\\(${capped}\\) \\{\\s*margin-inline-start: auto;`);
    expect(css).toMatch(right);
  });
});
