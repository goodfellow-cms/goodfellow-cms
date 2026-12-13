import { colorSchemeScript, themeSchema } from "@goodfellow-cms/core";

/**
 * Puts a visitor's light or dark choice from the Dark mode switch back on
 * `<html>` before anything shows, on every page: the site's own pages put it
 * back too (their layout's theme), but sign-in, account, and the other pages
 * outside it have only app/site.css's colors, which follow it.
 */
export const RESTORE_COLOR_SCHEME = colorSchemeScript(themeSchema.parse({ darkMode: true })) ?? "";
