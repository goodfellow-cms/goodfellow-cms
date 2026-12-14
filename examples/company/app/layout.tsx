import type { ReactNode } from "react";
import { colorSchemeFor } from "@/lib/color-scheme";
import { site } from "@/lib/site";

// Around the admin panel and sign-in too, so it never needs the content repository: see `language()`.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const language = await site.language();
  // Read with `language()`, once a request. Light where the site can't be read, so the admin panel and sign-in open.
  const theme = await site.loadSite().then(
    (content) => content.settings.theme,
    () => undefined,
  );
  const scheme = colorSchemeFor(theme);
  return (
    // A visitor's light or dark choice is put back on <html> before React starts (see the Dark mode switch block).
    <html lang={language} data-dark-mode={scheme.darkMode ? "" : undefined} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Goodfellow's own script, which puts back the visitor's light or dark choice */}
        {scheme.script && <script dangerouslySetInnerHTML={{ __html: scheme.script }} />}
        {/* The site's colors for sign-in, account, and the other pages outside its own layout; escaped already. */}
        {scheme.colors && (
          <style href="goodfellow-site-colors" precedence="default">
            {scheme.colors}
          </style>
        )}
      </head>
      <body>{children}</body>
    </html>
  );
}
