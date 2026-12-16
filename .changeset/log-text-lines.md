---
"@goodfellow-cms/core": patch
---

The line `goodfellow build` prints about a failed build writes each `#` in its JSON as an escape, which reads back the same, the nightly check's report keeps the live site's date to one line, and the WordPress and Markdown import and export reports write each line as one line, with control characters and `##[` taken out of the names and notes they show.
