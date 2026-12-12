---
"@goodfellow-cms/admin": patch
---

Drafts kept in the browser, on full-stack sites, in demos, and on the development servers, are kept for the person who signed in, and so is which draft the browser was working in: someone else signing in on the same browser never opens them, and they're forgotten as that person signs in, however the sign-in before theirs ended, whether by signing out, a sign-in that ran out, or signing out of the site itself where the admin panel has no address to sign out at. A person whose sign-in ran out finds their draft again when they sign in, where nobody else has meanwhile. A draft kept in the browser before this release is forgotten when someone next signs in, since nothing says whose it was.
