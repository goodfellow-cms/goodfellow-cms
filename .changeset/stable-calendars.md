---
"@goodfellow-cms/core": patch
"goodfellow": patch
"@goodfellow-cms/next": patch
---

Calendar files' events are stamped (`DTSTAMP`) with when each file last changed, rather than when it was built: `SOURCE_DATE_EPOCH` where it's set and otherwise the latest commit's time, or, where it's later, the last `showFrom` or `hideAfter` that came due of an event the file has or had, since that puts an event in or takes one out with no new commit. So `goodfellow build` and `goodfellow-next finish` write the same calendars from the same files, an unchanged site's nightly build doesn't upload them again, and one calendar's schedules leave the others as they were. Schedules of items that aren't events, or that hide them before they show them, change no calendar. Collections whose items come from another system are still stamped when they're written, since their items change without a commit, and so are a site's calendars where it has neither `SOURCE_DATE_EPOCH` nor a git history. A calendar's time zone (`VTIMEZONE`) still covers the years around the build's, and comes from Node.js's time zone data, so it can change at New Year in UTC, or with a newer Node.js. `sourceDate()` from `@goodfellow-cms/core/node` gives the files' time, and `calendarStamp()` from `@goodfellow-cms/core` each calendar file's.
