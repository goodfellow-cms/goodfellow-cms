import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASED_SITE_FILES, SITE_FILES_RECORD, UPDATE_FILES } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { NEXT_SITE_FILES, nextSiteFiles, siteFilesRecord } from "./site-files.js";

const STARTER = join(import.meta.dirname, "../../../templates/next");

describe("NEXT_SITE_FILES", () => {
  it("are the Next.js starter's files as it has them now", () => {
    for (const file of NEXT_SITE_FILES) {
      expect(readFileSync(join(STARTER, file.path), "utf8"), file.path).toBe(file.content);
    }
  });

  it("are files the nightly update's publish job lets an update change", () => {
    for (const file of NEXT_SITE_FILES) expect(UPDATE_FILES, file.path).toContain(file.path);
    expect([...RELEASED_SITE_FILES].sort()).toEqual(NEXT_SITE_FILES.map((file) => file.path).sort());
  });

  it("are listed in the package's record by the hash of the text this release writes, and no other", () => {
    const hash = (text: string) => createHash("sha256").update(text).digest("hex");
    const record = siteFilesRecord();
    for (const file of NEXT_SITE_FILES) {
      expect(record.files[file.path]).toEqual([hash(file.content)]);
      // An earlier text, such as the admin page from before the editor's frames, which loads the site's blocks on
      // the page that holds the editor's sign-in, is never one an update may write.
      for (const earlier of file.earlier) expect(record.files[file.path]).not.toContain(hash(earlier));
    }
    expect(NEXT_SITE_FILES.find((file) => file.path === "app/admin/page.tsx")?.earlier.length).toBeGreaterThan(0);
    // The build writes it into the package, where the publish jobs read it from npm.
    expect(JSON.parse(readFileSync(join(import.meta.dirname, "..", SITE_FILES_RECORD), "utf8"))).toEqual(record);
  });
});

describe("nextSiteFiles", () => {
  const paths = (files: readonly { path: string }[]) => files.map((file) => file.path);

  it("keeps every starter file on a site whose admin page is the starter's, now or before the frames", () => {
    const admin = NEXT_SITE_FILES.find((file) => file.path === "app/admin/page.tsx");
    expect(nextSiteFiles(admin?.content)).toBe(NEXT_SITE_FILES);
    expect(nextSiteFiles(admin?.earlier[0]?.replace(/\n/g, "\r\n"))).toBe(NEXT_SITE_FILES);
  });

  it("adds no editor page where the site has an admin page of its own, as a full-stack site does", () => {
    const fullStack = readFileSync(join(import.meta.dirname, "../../../examples/company/app/admin/page.tsx"), "utf8");
    expect(paths(nextSiteFiles(fullStack))).not.toContain("app/admin/editor/page.tsx");
    expect(paths(nextSiteFiles(fullStack))).toContain("vercel.json");
  });

  it("keeps nothing up to date on a site without an admin panel", () => {
    expect(nextSiteFiles(undefined)).toEqual([]);
  });
});
