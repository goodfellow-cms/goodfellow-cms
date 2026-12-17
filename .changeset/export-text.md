---
"@goodfellow-cms/core": patch
---

Exports and RSS feeds show editors' text as the site does. The WordPress export escapes titles, excerpts, menu labels,
and categories' names, which WordPress shows as HTML, and writes a rich-text summary's excerpt as the HTML a page shows;
the Markdown export escapes `<` in text and writes the HTML in Markdown items as text, with the Markdown inside a block
of HTML written as text too, addresses included, and the HTML in tables' cells, as the site shows it; and RSS titles and descriptions
are escaped as HTML too, since feed readers show them as HTML. Summaries' text decodes every entity, such as `&mdash;`,
rather than only a few, so it shows the character on the site and in feeds.
