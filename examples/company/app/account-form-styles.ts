/**
 * The classes of the account pages' forms (sign-up, choosing or resetting a password, and the account screen), from
 * the theme's colors, so their fields, buttons, links, and messages look like the site's. Field borders take
 * `--color-input`, as the site's own forms do: `@goodfellow-cms/react/theme.css` mixes it from the text and page colors
 * so that it stands out at 3:1 or more against the page (about 3.7:1 with this site's colors), unless the site's CSS
 * sets `--input` itself.
 */
export const fieldClass =
  "rounded-md border border-input bg-background px-3 py-2 text-foreground pointer-coarse:text-base";
export const labelClass = "grid gap-1 text-sm font-medium";
export const submitClass =
  "rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50";
export const secondaryClass =
  "rounded-md border border-input bg-background px-4 py-2 font-medium text-foreground transition hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
export const alertClass = "rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive";
export const linkClass = "text-primary underline underline-offset-4 hover:opacity-80";
