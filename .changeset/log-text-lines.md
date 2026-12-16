---
"@goodfellow-cms/core": patch
"goodfellow": patch
---

The line `goodfellow build` prints about a failed build writes each `#` in its JSON as an escape, which reads back the same, and its GitHub Actions annotation shows `##[` in the message as `## [`. The nightly check's report keeps the live site's date to one line, and the WordPress and Markdown import and export reports write each line as one line, with control characters and `##[` taken out of the names and notes they show. An export's report names the file or folder written as it is, in quotes with escapes where its name holds a control character or `##[`.
