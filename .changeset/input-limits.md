---
"@goodfellow-cms/core": patch
"@goodfellow-cms/blocks": patch
---

Reading another calendar stops after a set number of repeats and occurrences, shared by every calendar in the file and spent on events that don't repeat first, leaves out an event whose UID can't be read rather than the whole file, takes time in step with how many events a file has, changes an occurrence only in the event with its UID, and builds keep up to 50 calendars at a time. The app API stops reading a request's body once it's larger than it accepts, whatever its `Content-Length` says, without waiting on a clone of the request that nobody reads.
