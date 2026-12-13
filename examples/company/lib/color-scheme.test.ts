import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESTORE_COLOR_SCHEME } from "./color-scheme.ts";

/** What `<html>`'s color scheme attribute is after the script runs with `saved` in the browser's storage. */
function schemeAfter(saved: string | null): string | undefined {
  const attributes = new Map<string, string>();
  const document = { documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value) } };
  const localStorage = { getItem: () => saved };
  new Function("document", "localStorage", RESTORE_COLOR_SCHEME)(document, localStorage);
  return attributes.get("data-gf-color-scheme");
}

describe("a visitor's light or dark choice outside the site's own pages", () => {
  it("is put back on <html> by the root layout's script", async () => {
    expect(schemeAfter("dark")).toBe("dark");
    expect(schemeAfter("light")).toBe("light");
    expect(schemeAfter(null)).toBeUndefined();
    const layout = await readFile(join(import.meta.dirname, "../app/layout.tsx"), "utf8");
    expect(layout).toContain("__html: RESTORE_COLOR_SCHEME");
  });

  it("is followed by app/site.css's colors, Dark on a computer set to light too", async () => {
    const css = await readFile(join(import.meta.dirname, "../app/site.css"), "utf8");
    const chosen = css.slice(css.indexOf(':where(:root[data-gf-color-scheme="dark"])'));
    expect(chosen).not.toBe(css);
    // Outside the computer's setting, with the same colors.
    const rule = chosen.slice(0, chosen.indexOf("}"));
    expect(rule).not.toContain("@media");
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    const colors = (text: string) => [...text.matchAll(/--[a-z-]+: #[0-9a-f]+;/g)].map((match) => match[0]);
    expect(colors(rule)).toEqual(colors(media.slice(0, media.indexOf("}"))));
    expect(colors(rule).length).toBeGreaterThan(5);
  });
});
