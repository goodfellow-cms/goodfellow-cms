---
"@goodfellow-cms/core": patch
"@goodfellow-cms/github": patch
"@goodfellow-cms/gitlab": patch
"@goodfellow-cms/bitbucket": patch
"@goodfellow-cms/next": patch
"goodfellow": patch
---

Fix findings from a security review of full-stack sites' API, the token broker, and the GitHub, GitLab, and Bitbucket backends. Full-stack sites' API refuses two changes to one file in one write, and reviews of changes made from an older version of the site. The broker refuses paths that aren't plain. Backends refuse `.` and `..` wherever a value goes into the host's addresses, send sign-ins only to `https://` host addresses, and refuse writes to paths that aren't plain. GitHub's sign-in revokes tokens a renewal brings after signing out, its publishing app's token is never given out again once GitHub refuses it, and its setup takes only `https://` links. GitLab's backend publishes against the branch's newest commit, lists every open review, never counts "No one" as editors being able to publish, ends its OAuth sign-in at GitLab on sign-out, keeping nothing a renewal brings afterwards, passes tasks' input in base64 so GitLab can't read variables in it, and turns updates on only where the pipeline has an update job, keeping wildcard protections' levels, read from every page of the project's protections. GitLab Pages domains given with capitals are still taken. Bitbucket's sign-in needs write access, and its changed files are listed in full or not at all. Redirect sign-ins always take the code or token out of the address, even where what the tab kept can't be read.
