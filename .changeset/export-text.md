---
"@goodfellow-cms/core": patch
---

Exports and RSS feeds show editors' text as the site does. The WordPress export escapes titles, excerpts, menu labels,
and categories' names, which WordPress shows as HTML; the Markdown export escapes `<` in text and writes the HTML in
Markdown items as text; and RSS descriptions are escaped as HTML too, since feed readers show them as HTML.
