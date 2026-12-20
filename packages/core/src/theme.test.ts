import { describe, expect, it } from "vitest";
import { colorSchemeScript } from "./color-scheme.js";
import { isPartName, siteSettingsSchema } from "./content/schemas.js";
import { contrastRatio } from "./contrast.js";
import {
  CONTROL_CONTRAST,
  codeStyle,
  colorSchemeMeta,
  DEFAULT_CODE_THEMES,
  DEFAULT_DARK_THEME_COLORS,
  DEFAULT_THEME_COLORS,
  escapeStyleText,
  googleFontsUrl,
  themeToCss,
} from "./theme.js";

const theme = (input: object) => siteSettingsSchema.parse({ version: 1, theme: input }).theme;
const themeSchemaAccepts = (input: object) => siteSettingsSchema.safeParse({ version: 1, theme: input }).success;

describe("theme colors", () => {
  it("take color functions inside each other, but no function that loads anything", () => {
    const accepts = (primary: string) => themeSchemaAccepts({ colors: { primary } });
    for (const color of [
      "#1e3a8a",
      "rgb(30 58 138)",
      "color-mix(in srgb, rgb(0 0 0) 40%, white)",
      "navy",
      "oklch(from navy l c round(h, 10))",
      "rgb(from red r g b / abs(-0.5))",
      "oklch(from navy l c sin(h))",
      "light-dark(white, contrast-color(white))",
      "contrast-color(white)",
      "oklch(from navy l c atan2(1, 2))",
    ]) {
      expect(accepts(color), color).toBe(true);
    }
    for (const color of [
      "color-mix(in srgb, url(https://tracker.example/p.png) 50%, red)",
      "light-dark(red, URL(//tracker.example/p))",
      "rgb(image-set(x) 0 0)",
      "color-mix(in srgb, myurl(x) 50%, red)",
      "light-dark(white, contrast-color2(white))",
    ]) {
      expect(accepts(color), color).toBe(false);
    }
  });
});

describe("themeToCss", () => {
  it("fills in defaults and uses shadcn variable names", () => {
    const css = themeToCss(theme({ colors: { primary: "#1e3a8a", primaryForeground: "white" } }));
    expect(css).toMatch(/^:root\{/);
    expect(css).toContain("--primary:#1e3a8a;");
    expect(css).toContain("--primary-foreground:white;");
    expect(css).toContain("--background:#ffffff;");
    expect(css).toContain("--radius:0.5rem;");
    expect(css).toContain("--gf-font-heading:var(--gf-font-body)");
  });

  it("uses the theme's fonts with fallbacks", () => {
    const css = themeToCss(theme({ fonts: { heading: "Cinzel", body: "Lato" } }));
    expect(css).toContain('--gf-font-heading:"Cinzel", ui-sans-serif');
    expect(css).toContain('--gf-font-body:"Lato", ui-sans-serif');
  });

  it("falls back to the computer's fonts of the same kind", () => {
    const css = themeToCss(
      theme({ fonts: { heading: "Fraunces", headingCategory: "serif", body: "Fira Code", bodyCategory: "monospace" } }),
    );
    expect(css).toContain('--gf-font-heading:"Fraunces", ui-serif, Georgia,');
    expect(css).toContain('--gf-font-body:"Fira Code", ui-monospace,');
    expect(themeToCss(theme({ fonts: { heading: "Bangers", headingCategory: "display" } }))).toContain(
      '--gf-font-heading:"Bangers", ui-sans-serif',
    );
  });
});

describe("form fields' edge", () => {
  const field = (css: string, at = 0) => [...css.matchAll(/--gf-field:([^;}]+)/g)][at]?.[1];

  it("has WCAG's 3:1 against the background, light and dark, with the default colors", () => {
    const css = themeToCss(theme({ darkMode: true }));
    for (const [at, colors] of [
      [0, DEFAULT_THEME_COLORS],
      [1, DEFAULT_DARK_THEME_COLORS],
    ] as const) {
      const edge = field(css, at);
      expect(edge).toBeDefined();
      expect(contrastRatio(edge ?? "", colors.background)).toBeGreaterThanOrEqual(CONTROL_CONTRAST);
    }
  });

  it("keeps a border that already stands out, whatever the text's color", () => {
    // A dark theme whose text passes 4.5:1, but where a mix of the text and background would barely show.
    const colors = { background: "#000000", foreground: "#757575", border: "#ffffff" };
    expect(field(themeToCss(theme({ colors })))).toBe("#ffffff");
    const dark = themeToCss(theme({ darkMode: true, darkColors: colors }));
    expect(field(dark, 1)).toBe("#ffffff");
    expect(field(dark, 2)).toBe("#ffffff");
  });

  it("darkens or lightens a faint border only as far as 3:1", () => {
    for (const [border, background] of [
      ["#eeeeee", "#ffffff"],
      ["#1a1a1a", "#000000"],
      ["#fde68a", "#fffbeb"],
    ] as const) {
      const edge = field(themeToCss(theme({ colors: { border, background } }))) ?? "";
      const ratio = contrastRatio(edge, background) ?? 0;
      expect(ratio).toBeGreaterThanOrEqual(CONTROL_CONTRAST);
      expect(ratio).toBeLessThan(CONTROL_CONTRAST + 0.2);
    }
  });

  it("is left to the stylesheet where the theme's colors can't be read", () => {
    expect(themeToCss(theme({ colors: { border: "silver" } }))).not.toContain("--gf-field");
  });

  it("is left to the stylesheet where the background lets what's behind it through", () => {
    // Over the opaque #505050 a black border would be lightened to about #9e9e9e, which shows only 2.68:1 over the
    // white that a transparent background actually shows.
    expect(themeToCss(theme({ colors: { background: "#50505000", border: "#000000" } }))).not.toContain("--gf-field");
    const css = themeToCss(
      theme({
        darkMode: true,
        colors: { border: "#000000" },
        darkColors: { background: "rgb(0 0 0 / 50%)", border: "#ffffff" },
      }),
    );
    expect(field(css, 0)).toBe("#000000");
    expect(field(css, 1)).toBe("initial");
    expect(field(css, 2)).toBe("initial");
  });

  it("takes back the light colors' edge in dark mode where the dark colors can't be read", () => {
    const css = themeToCss(
      theme({
        darkMode: true,
        colors: { border: "#000000" },
        darkColors: { background: "#000000", border: "silver" },
      }),
    );
    expect(field(css, 0)).toBe("#000000");
    expect(field(css, 1)).toBe("initial");
    expect(field(css, 2)).toBe("initial");
  });

  it("is opaque, with 3:1, where the theme's border lets the background through", () => {
    for (const border of ["#00000000", "#0000", "rgb(0 0 0 / 10%)", "rgba(0, 0, 0, 0.1)", "hsl(0 0% 0% / 0)"]) {
      const edge = field(themeToCss(theme({ colors: { border, background: "#ffffff" } }))) ?? "";
      expect(edge, border).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatio(edge, "#ffffff") ?? 0, border).toBeGreaterThanOrEqual(CONTROL_CONTRAST);
    }
    // A translucent border that already stands out keeps the color it shows, made opaque.
    expect(field(themeToCss(theme({ colors: { border: "#000000cc", background: "#ffffff" } })))).toBe("#333333");
  });
});

describe("dark mode", () => {
  it("is off unless the site turns it on, keeping its dark colors meanwhile", () => {
    const light = theme({ darkColors: { background: "#000000" } });
    expect(themeToCss(light)).not.toContain("prefers-color-scheme");
    expect(themeToCss(light)).not.toContain("color-scheme");
    expect(colorSchemeMeta(light)).toBeUndefined();
    expect(light.darkColors).toEqual({ background: "#000000" });
  });

  it("follows the visitor's setting, and previews can show either", () => {
    const css = themeToCss(theme({ darkMode: true, darkColors: { primary: "#93c5fd" } }));
    expect(css).toContain(":root{color-scheme:light dark}");
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\)\{:root:not\(\[data-gf-color-scheme="light"\]\)\{[^}]*--primary:#93c5fd;/,
    );
    // Colors the site doesn't set come from the default dark theme.
    expect(css).toContain("--background:#0a0a0a");
    expect(css).toMatch(/:root\[data-gf-color-scheme="dark"\]\{[^}]*--primary:#93c5fd;[^}]*color-scheme:dark\}/);
    expect(css).toContain(':root[data-gf-color-scheme="light"]{color-scheme:light}');
    expect(colorSchemeMeta(theme({ darkMode: true }))).toBe("light dark");
  });
});

describe("the visitor's choice from the Dark mode switch", () => {
  it("is put back before the page shows, on sites with dark mode only", () => {
    expect(colorSchemeScript(theme({}))).toBeUndefined();
    const script = colorSchemeScript(theme({ darkMode: true })) ?? "";
    const root = {
      attributes: {} as Record<string, string>,
      setAttribute(name: string, value: string) {
        this.attributes[name] = value;
      },
    };
    const run = (stored: string | null) => {
      root.attributes = {};
      new Function("localStorage", "document", script)({ getItem: () => stored }, { documentElement: root });
      return root.attributes;
    };
    expect(run("dark")).toEqual({ "data-gf-color-scheme": "dark" });
    expect(run("light")).toEqual({ "data-gf-color-scheme": "light" });
    expect(run(null)).toEqual({});
    expect(run("purple")).toEqual({});
    // Storage that can't be read, as in some private windows, leaves the page following the computer.
    expect(() =>
      new Function("localStorage", "document", script)(
        {
          getItem: () => {
            throw new Error("blocked");
          },
        },
        { documentElement: root },
      ),
    ).not.toThrow();
  });
});

describe("codeStyle", () => {
  it("uses GitHub's themes and their backgrounds unless the site chooses others", () => {
    expect(codeStyle(theme({}))).toEqual({ ...DEFAULT_CODE_THEMES, siteBackground: false, darkMode: false });
    expect(codeStyle(undefined)).toEqual({ ...DEFAULT_CODE_THEMES, siteBackground: false, darkMode: false });
    expect(
      codeStyle(
        theme({
          darkMode: true,
          colors: { muted: "#f5ece2" },
          darkColors: { muted: "#18241d" },
          code: { light: "everforest-light", dark: "everforest-dark", background: "site" },
        }),
      ),
    ).toEqual({
      light: "everforest-light",
      dark: "everforest-dark",
      siteBackground: true,
      darkMode: true,
      lightBackground: "#f5ece2",
      darkBackground: "#18241d",
    });
  });

  it("falls back to the defaults for themes Goodfellow doesn't offer, or on the wrong side", () => {
    expect(codeStyle(theme({ code: { light: "github-dark", dark: "no-such-theme" } }))).toMatchObject(
      DEFAULT_CODE_THEMES,
    );
  });

  it("refuses names that aren't theme names", () => {
    expect(() => theme({ code: { light: "../themes/x" } })).toThrow();
  });
});

describe("googleFontsUrl", () => {
  it("requests each font once", () => {
    expect(googleFontsUrl(theme({ fonts: { heading: "Cinzel Decorative", body: "Cinzel Decorative" } }))).toBe(
      "https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@400;500;600;700&display=swap",
    );
  });

  it("returns nothing without fonts", () => {
    expect(googleFontsUrl(theme({}))).toBeUndefined();
  });
});

describe("escapeStyleText", () => {
  it("prevents closing the style element", () => {
    const escaped = escapeStyleText("a{} </style><script>alert(1)</script> </STYLE> <!--");
    expect(escaped).not.toMatch(/<\/style/i);
    expect(escaped).not.toContain("<!--");
  });
});

describe("blocks' parts", () => {
  it("names parts gf- and lowercase words", () => {
    expect(isPartName("gf-card-title")).toBe(true);
    expect(isPartName("gf-code")).toBe(true);
    expect(isPartName("card-title")).toBe(false);
    expect(isPartName("gf-card--title")).toBe(false);
    expect(isPartName("gf-")).toBe(false);
  });

  it("keeps classes for parts by name", () => {
    expect(theme({ parts: { "gf-card-title": "text-xl", "gf-heading": "tracking-tight" } }).parts).toEqual({
      "gf-card-title": "text-xl",
      "gf-heading": "tracking-tight",
    });
  });

  it("refuses names that aren't parts' and classes that could close an attribute or tag", () => {
    expect(() => theme({ parts: { heading: "text-xl" } })).toThrow(/part's name/);
    expect(() => theme({ parts: { "gf-Heading": "text-xl" } })).toThrow(/part's name/);
    expect(() => theme({ parts: { "gf-heading": "text-xl<script>" } })).toThrow(/CSS classes/);
    expect(() => theme({ parts: { "gf-heading": "text-xl\nfoo" } })).toThrow(/CSS classes/);
  });
});
