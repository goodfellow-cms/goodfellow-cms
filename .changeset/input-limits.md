---
"@goodfellow-cms/core": patch
"@goodfellow-cms/blocks": patch
---

Reading another calendar stops after a set number of repeats and occurrences, and builds keep up to 50 calendars at a time. The app API stops reading a request's body once it's larger than it accepts, whatever its `Content-Length` says.
