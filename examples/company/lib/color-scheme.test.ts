import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { themeSchema } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { colorSchemeFor } from "./color-scheme.ts";

const DARK_MODE = themeSchema.parse({ darkMode: true });
const LIGHT_ONLY = themeSchema.parse({});

/** What `<html>`'s color scheme attribute is after `script` runs with `saved` in the browser's storage. */
function schemeAfter(script: string, saved: string | null): string | undefined {
  const attributes = new Map<string, string>();
  const document = { documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value) } };
  const localStorage = { getItem: () => saved };
  new Function("document", "localStorage", script)(document, localStorage);
  return attributes.get("data-gf-color-scheme");
}

/** The selector of each rule in `css` that gives the page its dark background, on the line before its `{`. */
function darkSelectors(css: string): string[] {
  const rules = [...css.matchAll(/([^{}]*)\{[^{}]*--background: #10141a;/g)];
  return rules.map((rule) => (rule[1] ?? "").trim().split("\n").at(-1) ?? "");
}

describe("a visitor's light or dark choice outside the site's own pages", () => {
  it("is put back on <html> by the root layout's script where the site has dark mode", async () => {
    const { script, darkMode } = colorSchemeFor(DARK_MODE);
    expect(darkMode).toBe(true);
    expect(schemeAfter(script ?? "", "dark")).toBe("dark");
    expect(schemeAfter(script ?? "", "light")).toBe("light");
    expect(schemeAfter(script ?? "", null)).toBeUndefined();
    const layout = await readFile(join(import.meta.dirname, "../app/layout.tsx"), "utf8");
    expect(layout).toContain("__html: scheme.script");
    expect(layout).toContain('data-dark-mode={scheme.darkMode ? "" : undefined}');
  });

  it("is never put back on a light-only site, or where the site can't be read", () => {
    expect(colorSchemeFor(LIGHT_ONLY)).toEqual({ darkMode: false });
    expect(colorSchemeFor(undefined)).toEqual({ darkMode: false });
  });

  it("is followed by app/site.css's colors, Dark on a computer set to light too", async () => {
    const css = await readFile(join(import.meta.dirname, "../app/site.css"), "utf8");
    const chosen = css.slice(css.indexOf(':where(:root[data-dark-mode][data-gf-color-scheme="dark"])'));
    expect(chosen).not.toBe(css);
    // Outside the computer's setting, with the same colors.
    const rule = chosen.slice(0, chosen.indexOf("}"));
    expect(rule).not.toContain("@media");
    const media = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    const colors = (text: string) => [...text.matchAll(/--[a-z-]+: #[0-9a-f]+;/g)].map((match) => match[0]);
    expect(colors(rule)).toEqual(colors(media.slice(0, media.indexOf("}"))));
    expect(colors(rule).length).toBeGreaterThan(5);
  });

  it("leaves a light-only site's pages light in app/site.css, on a computer set to dark too", async () => {
    const css = await readFile(join(import.meta.dirname, "../app/site.css"), "utf8");
    const selectors = darkSelectors(css);
    expect(selectors).toHaveLength(2);
    for (const selector of selectors) expect(selector).toMatch(/^:where\(:root\[data-dark-mode\][^)]*\)+$/);
  });
});
