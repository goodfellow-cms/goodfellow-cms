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

  it("are listed in the package's record by the hash of every text a release has written", () => {
    const hash = (text: string) => createHash("sha256").update(text).digest("hex");
    const record = siteFilesRecord();
    for (const file of NEXT_SITE_FILES) {
      expect(record.files[file.path]).toEqual([file.content, ...file.earlier].map(hash));
    }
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
