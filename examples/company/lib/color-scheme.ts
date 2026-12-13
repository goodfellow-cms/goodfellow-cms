import {
  COLOR_SCHEME_ATTRIBUTE,
  colorSchemeScript,
  DEFAULT_THEME_COLORS,
  darkThemeColor,
  escapeStyleText,
  THEME_COLORS,
  type Theme,
  type ThemeColor,
} from "@goodfellow-cms/core";

/**
 * What the root layout puts on every page for light and dark, from the site's theme: `undefined` where the site can't
 * be read, which leaves them light, since the admin panel and sign-in still open then (see `language()`). Every site
 * gets `colors`, its Site Settings colors, which sign-in, account, and the other pages outside the site's own layout
 * show in place of app/site.css's own, which stay for when the site can't be read. A site with dark mode (Site
 * Settings) also gets the script that puts a visitor's choice from the Dark mode switch back on `<html>` before
 * anything shows, and `<html data-dark-mode>`, which app/site.css's dark colors need: the site's own pages put the
 * choice back too (their layout's theme). A light-only site gets neither, so those pages are always light, as its own
 * are, on a computer set to dark, or for a visitor who chose Dark while the site had dark mode.
 */
export function colorSchemeFor(theme: Theme | undefined): { script?: string; darkMode: boolean; colors?: string } {
  if (!theme) return { darkMode: false };
  const colors = siteColors(theme);
  if (!theme.darkMode) return { darkMode: false, colors };
  const script = colorSchemeScript(theme);
  return { ...(script && { script }), darkMode: true, colors };
}

/** A theme color's variable, as `themeToCss()` names it: `mutedForeground` is `--muted-foreground`. */
function variable(name: ThemeColor): string {
  return `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * The theme's colors as `themeToCss()` writes them, with the same selectors and values, and the `color-scheme` each
 * gives, so a color such as `light-dark()` resolves as the visitor's choice says, as on the site's own pages; nothing
 * else: no fonts or radius, whose values the site's own pages write with their fonts' stand-ins. So on those pages,
 * which have both, it makes no difference which comes last.
 */
function siteColors(theme: Theme): string {
  const light = THEME_COLORS.map((name) => `${variable(name)}:${theme.colors[name] ?? DEFAULT_THEME_COLORS[name]}`);
  if (!theme.darkMode) return escapeStyleText(`:root{${light.join(";")}}`);
  const dark = THEME_COLORS.map((name) => `${variable(name)}:${darkThemeColor(theme, name)}`).join(";");
  const scheme = (value: string) => `[${COLOR_SCHEME_ATTRIBUTE}="${value}"]`;
  return escapeStyleText(
    `:root{${light.join(";")}}` +
      `:root{color-scheme:light dark}` +
      `@media (prefers-color-scheme: dark){:root:not(${scheme("light")}){${dark}}}` +
      `:root${scheme("light")}{color-scheme:light}` +
      `:root${scheme("dark")}{${dark};color-scheme:dark}`,
  );
}
