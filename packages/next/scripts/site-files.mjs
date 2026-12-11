// Writes the record of the site files this release writes (`SITE_FILES_RECORD`), which the jobs that publish nightly
// updates read from npm, so an update can change those files only to Goodfellow's own texts.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_FILES_RECORD } from "@goodfellow-cms/core";
import { siteFilesRecord } from "../dist/site-files.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
writeFileSync(join(root, SITE_FILES_RECORD), `${JSON.stringify(siteFilesRecord(), null, 2)}\n`);
