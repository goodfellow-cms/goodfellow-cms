---
"@goodfellow-cms/gitlab": patch
---

A save to GitLab that lands on top of someone else's commit made in the moment after the branch was checked is now reverted and refused as a conflict, as it is on GitHub and Bitbucket, so it's checked again against the site as it is now. Where GitLab can't revert it, the save says so and asks to check the site's history.
