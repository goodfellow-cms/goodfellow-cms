import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { themeSchema, themeToCss } from "@goodfellow-cms/core";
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
    const { script, darkMode } = colorSchemeFor(LIGHT_ONLY);
    expect(script).toBeUndefined();
    expect(darkMode).toBe(false);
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

/**
 * Each theme color (`--name: value`) and `color-scheme` a stylesheet's rules give, by the rule's selector, leaving out
 * fonts, the radius, and Goodfellow's own variables (`--gf-…`), which aren't the theme's colors.
 */
function colorRules(css: string): string[] {
  return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .map((rule) => {
      const colors = (rule[2] ?? "")
        .split(";")
        .map((declaration) => declaration.trim().replace(/\s*:\s*/, ":"))
        .filter(
          (declaration) =>
            declaration.startsWith("color-scheme:") ||
            (declaration.startsWith("--") && !/^--(radius|gf-)/.test(declaration)),
        );
      return `${(rule[1] ?? "").trim()}{${colors.join(";")}}`;
    })
    .filter((rule) => !rule.endsWith("{}"));
}

describe("the site's colors outside its own pages", () => {
  const CUSTOM = { background: "#fdf6e3", primary: "#b58900", foreground: "#073642" };
  const DARK = { background: "#002b36", primary: "#2aa198" };

  it("are Site Settings' colors, as the site's own pages have them", () => {
    const light = themeSchema.parse({ colors: CUSTOM });
    const { colors } = colorSchemeFor(light);
    expect(colors).toContain("--background:#fdf6e3");
    expect(colors).toContain("--primary:#b58900");
    expect(colors).not.toContain("prefers-color-scheme");
    expect(colorRules(colors ?? "")).toEqual(colorRules(themeToCss(light)));
  });

  it("follow the site's dark colors, chosen or the computer's, where it has dark mode", () => {
    const dark = themeSchema.parse({ colors: CUSTOM, darkMode: true, darkColors: DARK });
    const { colors } = colorSchemeFor(dark);
    expect(colors).toContain("--background:#002b36");
    expect(colors).toContain('[data-gf-color-scheme="dark"]');
    expect(colors).toContain("prefers-color-scheme: dark");
    expect(colorRules(colors ?? "")).toEqual(colorRules(themeToCss(dark)));
  });

  it("resolve light-dark() as the visitor's choice says, as the site's own pages do", () => {
    const dark = themeSchema.parse({ darkMode: true, darkColors: { background: "light-dark(#ffffff, #000000)" } });
    const { colors } = colorSchemeFor(dark);
    expect(colors).toContain(":root{color-scheme:light dark}");
    expect(colors).toContain(':root[data-gf-color-scheme="light"]{color-scheme:light}');
    expect(colors).toMatch(/:root\[data-gf-color-scheme="dark"\]\{[^}]*color-scheme:dark\}/);
    expect(colorSchemeFor(themeSchema.parse({ colors: CUSTOM })).colors).not.toContain("color-scheme:");
  });

  it("are put on every page by the root layout, under another name than the site's own theme", async () => {
    const layout = await readFile(join(import.meta.dirname, "../app/layout.tsx"), "utf8");
    expect(layout).toContain('<style href="goodfellow-site-colors" precedence="default">');
    expect(layout).toContain("{scheme.colors}");
  });
});
