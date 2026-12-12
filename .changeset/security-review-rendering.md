---
"@goodfellow-cms/admin": patch
"@goodfellow-cms/blocks": patch
"@goodfellow-cms/core": patch
"@goodfellow-cms/react": patch
"@goodfellow-cms/registry": patch
"goodfellow": patch
---

Hardening from a security review of Goodfellow's rendering, blocks, and registry:

- The Code block and Entry field show only HTML they made as the page was prepared, never highlighted code or Markdown a page's file says they made: until then, and wherever it isn't prepared, Code shows its code as text and Entry field its Markdown without highlighting, with its links canonical and under the base path as preparing the page leaves them. The editor runs `resolveData` on the header, footer, and synced blocks it draws, so they stay highlighted there, showing what's chosen now while it's resolving, never what was chosen before.
- Islands, and the site data pages with islands carry for the browser, get the site without members-only collections, as Next.js's Client Components do.
- On sites that ask visitors first, Custom HTML used as written waits for their agreement when it has anything that loads or runs, such as images, media, CSS addresses, or event handlers, not only scripts and frames (styles without addresses, drawings, and forms show at once; CSS is read with its character references and escapes spelled out, a CR LF ending an escape as one character, tags read by HTML's own spaces, so a no-break space starts or stays in a value, only in tags, values included, while text that names `url()` and references in text stay text, and an `=` or a quote in an unquoted attribute value starts nothing), and its scripts run after Next.js's navigations however their tag is written. HTML that would end the held template early is made safe, and what still loads after that waits too.
- An item's values never go into a `style` attribute of HTML a template shows as written, and go into a table's formatted cells escaped, as into rich text.
- The Document viewer frames a PDF only where its address, read as a browser reads it, is in the media library or its storage's own folder.
- Islands' HTML keeps every template in its place whatever characters the page's text holds.
- Numeric character references to no character read as the replacement character in feeds and highlighted code, rather than throwing; islands and images read only the build's own modules and the media library's own details; and photo credits never link to an address that would run code.
