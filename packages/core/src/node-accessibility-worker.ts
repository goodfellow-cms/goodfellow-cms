/**
 * A worker thread that checks built pages for `checkBuiltPagesKept()`, which starts it from beside
 * `node-accessibility.js` in core's build. It imports that module rather than a copy, so the checks' record names the
 * code that made them (`checker()`).
 */
import { serveChecks } from "./node-accessibility.js";

serveChecks();
