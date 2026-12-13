import { colorSchemeScript, type Theme } from "@goodfellow-cms/core";

/**
 * What the root layout puts on every page for light and dark, from the site's theme: `undefined` where the site can't
 * be read, which leaves them light, since the admin panel and sign-in still open then (see `language()`). A site with
 * dark mode (Site Settings) gets the script that puts a visitor's choice from the Dark mode switch back on `<html>` before
 * anything shows, and `<html data-dark-mode>`, which app/site.css's dark colors need: the site's own pages put the
 * choice back too (their layout's theme), but sign-in, account, and the other pages outside it have only those colors.
 * A light-only site gets neither, so those pages are always light, as its own are, on a computer set to dark, or for a
 * visitor who chose Dark while the site had dark mode.
 */
export function colorSchemeFor(theme: Theme | undefined): { script?: string; darkMode: boolean } {
  if (!theme?.darkMode) return { darkMode: false };
  const script = colorSchemeScript(theme);
  return { ...(script && { script }), darkMode: true };
}
