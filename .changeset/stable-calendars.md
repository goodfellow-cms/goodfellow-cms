---
"@goodfellow-cms/core": patch
"goodfellow": patch
"@goodfellow-cms/next": patch
---

Calendar files' events are stamped (`DTSTAMP`) with when the site last changed, `SOURCE_DATE_EPOCH` where it's set and otherwise the latest commit's time, rather than when it was built, so `goodfellow build` and `goodfellow-next finish` write the same calendars from the same files, and an unchanged site's nightly build doesn't upload them again. Collections whose items come from another system are still stamped when they're written, since their items change without a commit, and so are a site's calendars where it has neither `SOURCE_DATE_EPOCH` nor a git history. A calendar's time zone (`VTIMEZONE`) still covers the years around the build's, so it can change at New Year. `sourceDate()` from `@goodfellow-cms/core/node` gives the time.
