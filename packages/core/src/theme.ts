import { COLOR_SCHEME_ATTRIBUTE } from "./color-scheme.js";
import { type FontCategory, THEME_COLORS, type Theme, type ThemeColor } from "./content/schemas.js";
import { colorAlpha, ensureContrast, overBackground } from "./contrast.js";
import { customFont, customFontFaces, fontCategory } from "./custom-fonts.js";

/** The theme used for anything a site doesn't set. Neutral grays, so any brand color works on top. */
export const DEFAULT_THEME_COLORS: Record<ThemeColor, string> = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  primary: "#171717",
  primaryForeground: "#fafafa",
  secondary: "#f5f5f5",
  secondaryForeground: "#171717",
  muted: "#f5f5f5",
  // Darker than shadcn/ui's #737373, which is a little short of WCAG's 4.5:1 on `muted`.
  mutedForeground: "#6b6b6b",
  accent: "#f5f5f5",
  accentForeground: "#171717",
  border: "#e5e5e5",
};

/** The dark mode colors used for anything a site doesn't set: neutral dark surfaces with visible borders. */
export const DEFAULT_DARK_THEME_COLORS: Record<ThemeColor, string> = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  primary: "#fafafa",
  primaryForeground: "#171717",
  secondary: "#262626",
  secondaryForeground: "#fafafa",
  muted: "#171717",
  mutedForeground: "#a3a3a3",
  accent: "#262626",
  accentForeground: "#fafafa",
  border: "#3f3f46",
};

/**
 * The code themes Site Settings offers, by Shiki's name, with what the admin
 * panel calls them. `@goodfellow-cms/blocks` loads each one when a site uses it.
 */
export const CODE_THEMES = {
  light: {
    "github-light": "GitHub Light",
    "everforest-light": "Everforest Light",
    "vitesse-light": "Vitesse Light",
    "rose-pine-dawn": "Rosé Pine Dawn",
    "catppuccin-latte": "Catppuccin Latte",
    "solarized-light": "Solarized Light",
    "one-light": "One Light",
    "min-light": "Min Light",
    "gruvbox-light-soft": "Gruvbox Light",
    "kanagawa-lotus": "Kanagawa Lotus",
    "ayu-light": "Ayu Light",
    "material-theme-lighter": "Material Lighter",
    "night-owl-light": "Night Owl Light",
    "light-plus": "Visual Studio Code Light",
  },
  dark: {
    "github-dark": "GitHub Dark",
    "github-dark-dimmed": "GitHub Dark Dimmed",
    "everforest-dark": "Everforest Dark",
    "vitesse-dark": "Vitesse Dark",
    "kanagawa-dragon": "Kanagawa Dragon",
    "kanagawa-wave": "Kanagawa Wave",
    "rose-pine": "Rosé Pine",
    "rose-pine-moon": "Rosé Pine Moon",
    "catppuccin-mocha": "Catppuccin Mocha",
    "catppuccin-macchiato": "Catppuccin Macchiato",
    nord: "Nord",
    "one-dark-pro": "One Dark Pro",
    "tokyo-night": "Tokyo Night",
    "gruvbox-dark-medium": "Gruvbox Dark",
    "solarized-dark": "Solarized Dark",
    "night-owl": "Night Owl",
    "min-dark": "Min Dark",
    dracula: "Dracula",
    "material-theme-darker": "Material Darker",
    poimandres: "Poimandres",
    "ayu-dark": "Ayu Dark",
    vesper: "Vesper",
    "dark-plus": "Visual Studio Code Dark",
    monokai: "Monokai",
  },
} as const;

export type LightCodeTheme = keyof (typeof CODE_THEMES)["light"];
export type DarkCodeTheme = keyof (typeof CODE_THEMES)["dark"];

export const DEFAULT_CODE_THEMES = { light: "github-light", dark: "github-dark" } as const;

/** How a site's code is colored, from its theme, with defaults for anything it doesn't set or Goodfellow doesn't offer. */
export interface CodeStyle {
  light: LightCodeTheme;
  dark: DarkCodeTheme;
  /** Code colored like the page takes the site's panel color (`--muted`) rather than its theme's background. */
  siteBackground: boolean;
  /** Whether the site has dark mode, so code colored like the page needs its dark colors too. */
  darkMode: boolean;
  /** The site's light panel color (`--muted`), used to ensure token contrast when `siteBackground` is true. */
  lightBackground?: string;
  /** The site's dark panel color (`--muted`), used to ensure token contrast when `siteBackground` is true. */
  darkBackground?: string;
}

export function codeStyle(theme: Partial<Theme> | undefined): CodeStyle {
  const code = theme?.code;
  const light = code?.light && code.light in CODE_THEMES.light ? (code.light as LightCodeTheme) : undefined;
  const dark = code?.dark && code.dark in CODE_THEMES.dark ? (code.dark as DarkCodeTheme) : undefined;
  const siteBackground = code?.background === "site";
  return {
    light: light ?? DEFAULT_CODE_THEMES.light,
    dark: dark ?? DEFAULT_CODE_THEMES.dark,
    siteBackground,
    darkMode: theme?.darkMode === true,
    ...(siteBackground && {
      lightBackground: theme?.colors?.muted ?? DEFAULT_THEME_COLORS.muted,
      darkBackground: theme?.darkColors?.muted ?? DEFAULT_DARK_THEME_COLORS.muted,
    }),
  };
}

export const DEFAULT_RADIUS = "0.5rem";

const SANS_SERIF = "ui-sans-serif, system-ui, sans-serif";

/** The fonts shown while a site's font loads, or if it can't: the computer's own of the same kind. */
const FALLBACK_FONTS: Record<FontCategory, string> = {
  "sans-serif": SANS_SERIF,
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  monospace: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  // Computers' own display and handwriting fonts are too unlike each other to stand in.
  display: SANS_SERIF,
  handwriting: SANS_SERIF,
};

/**
 * Stand-ins for a theme's fonts: the computer's own fonts, resized to take the
 * same space as each, so text doesn't move when the font arrives. Builds make
 * them with `fontStandIns()` from `@goodfellow-cms/core/node`.
 */
export interface FontStandIns {
  /** The stand-ins' `@font-face` rules. */
  css: string;
  /** The heading font's stand-ins' names, the first the computer has used. */
  heading?: string[];
  /** The text font's stand-ins' names. */
  body?: string[];
}

/** A font, its stand-ins, and the computer's fonts of the same kind after it. */
function fontStack(family: string, category: FontCategory | undefined, standIns: string[] = []): string {
  const names = [family, ...standIns].map((name) => `"${name}"`).join(", ");
  return `${names}, ${FALLBACK_FONTS[category ?? "sans-serif"]}`;
}

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/**
 * Makes text safe to place inside a `<style>` element: nothing in it can close
 * the element or open an HTML comment.
 */
export function escapeStyleText(css: string): string {
  return css.replace(/<\/(style)/gi, "<\\/$1").replace(/<!--/g, "\\3c !--");
}

/**
 * The CSS custom properties for a theme, as a `:root` rule. Colors use
 * shadcn's variable names (`--primary`, `--primary-foreground`, …); fonts use
 * `--gf-font-heading` and `--gf-font-body`, with `standIns` after each font
 * where a build gives them.
 */
export function themeToCss(
  theme: Theme,
  standIns?: FontStandIns,
  options: {
    /** The site's base path, for its own fonts' addresses, which `applyBasePath()` doesn't reach in CSS. */
    base?: string | undefined;
    /**
     * Whether to write the site's own fonts' `@font-face` rules. The admin
     * panel's frames leave them out: they can't load the site's files, so they
     * add the fonts from their bytes (`installCustomFonts()`).
     */
    fontFaces?: boolean;
  } = {},
): string {
  const color = (name: ThemeColor) => theme.colors[name] ?? DEFAULT_THEME_COLORS[name];
  const declarations = THEME_COLORS.map((name) => `--${kebab(name)}:${color(name)}`);
  declarations.push(...fieldEdge(color("border"), color("background")));
  const darkRules = theme.darkMode ? darkModeCss(theme) : "";
  declarations.push(`--radius:${theme.radius ?? DEFAULT_RADIUS}`);
  const { heading, body } = theme.fonts;
  const headingCategory = fontCategory(theme, "heading");
  const bodyCategory = fontCategory(theme, "body");
  declarations.push(`--gf-font-body:${body ? fontStack(body, bodyCategory, standIns?.body) : SANS_SERIF}`);
  declarations.push(
    `--gf-font-heading:${heading ? fontStack(heading, headingCategory, standIns?.heading) : "var(--gf-font-body)"}`,
  );
  const faces = options.fontFaces === false ? "" : customFontFaces(theme, options.base);
  return escapeStyleText(`${faces}${standIns?.css ?? ""}:root{${declarations.join(";")}}${darkRules}`);
}

/** The contrast WCAG asks for between a control's edge and what's around it (1.4.11, non-text contrast). */
export const CONTROL_CONTRAST = 3;

/**
 * `--gf-field`, form fields' edge (`border-field` in `@goodfellow-cms/react/theme.css`): the theme's border color as
 * it shows over the background (opaque, where it lets the background through), made only as much darker or lighter as
 * WCAG's 3:1 against the background needs, so a border that already stands out stays as it is. Where either color
 * can't be read, such as a color name, or the background lets what's behind it through, so the color fields show over
 * isn't known, it's left out, so the stylesheet's own mix of the text and background colors is used instead, or, given `otherwise`, set to that: dark mode's rules give `initial`, which takes back the light
 * colors' value, so the stylesheet's mix is used there too.
 */
function fieldEdge(border: string, background: string, otherwise?: string): string[] {
  const edge = colorAlpha(background) === 1 ? overBackground(border, background) : undefined;
  if (edge === undefined) return otherwise === undefined ? [] : [`--gf-field:${otherwise}`];
  return [`--gf-field:${ensureContrast(edge, background, CONTROL_CONTRAST)}`];
}

/** A color in dark mode: the site's own, or the default. */
export function darkThemeColor(theme: Theme, name: ThemeColor): string {
  return theme.darkColors?.[name] ?? DEFAULT_DARK_THEME_COLORS[name];
}

/**
 * Dark mode's colors: when the visitor's computer is set to dark, unless a
 * preview shows the site light, and whenever a preview shows it dark.
 */
function darkModeCss(theme: Theme): string {
  const color = (name: ThemeColor) => darkThemeColor(theme, name);
  const colors = [
    ...THEME_COLORS.map((name) => `--${kebab(name)}:${color(name)}`),
    ...fieldEdge(color("border"), color("background"), "initial"),
  ].join(";");
  const attribute = (value: string) => `[${COLOR_SCHEME_ATTRIBUTE}="${value}"]`;
  return [
    `:root{color-scheme:light dark}`,
    `@media (prefers-color-scheme: dark){:root:not(${attribute("light")}){${colors}}}`,
    `:root${attribute("light")}{color-scheme:light}`,
    `:root${attribute("dark")}{${colors};color-scheme:dark}`,
  ].join("");
}

/**
 * The `<meta name="color-scheme">` a page has, which tells the browser the
 * page has a dark mode and lets blocks' `dark:` classes apply (see
 * `@goodfellow-cms/react/theme.css`). Light-only sites have none.
 */
export function colorSchemeMeta(theme: Theme): string | undefined {
  return theme.darkMode ? "light dark" : undefined;
}

/**
 * The Google Fonts stylesheet for a theme's fonts, or `undefined` if it uses none.
 * `display=swap` shows a stand-in font until each font arrives, so text is never
 * hidden; `fontPreloads()` has pages fetch the fonts early, so it rarely shows.
 */
export function googleFontsUrl(theme: Theme): string | undefined {
  // The site's own fonts come from its own files.
  const families = [
    ...new Set([theme.fonts.heading, theme.fonts.body].filter((family) => family && !customFont(theme, family))),
  ] as string[];
  if (families.length === 0) return undefined;
  const params = families.map((family) => `family=${family.trim().replace(/ +/g, "+")}:wght@400;500;600;700`).join("&");
  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}
