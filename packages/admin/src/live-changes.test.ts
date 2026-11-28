import type { ContentStore } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { changesAny, newerSite } from "./live-changes.js";

/** A store whose live revision and changed files are given. */
function store(latest: string, changed?: string[]): ContentStore {
  return {
    revision: async () => "loaded",
    latestRevision: async () => latest,
    read: async () => undefined,
    readBytes: async () => undefined,
    list: async () => [],
    write: async () => ({ revision: latest }),
    ...(changed && { changedPaths: async () => changed }),
  };
}

describe("newerSite", () => {
  it("finds nothing while the live site is the one loaded", async () => {
    expect(await newerSite(store("loaded", ["content/site.json"]), "loaded")).toBeUndefined();
  });

  it("names the files the admin panel shows that someone else changed", async () => {
    expect(await newerSite(store("theirs", ["content/pages/about.json", "package.json"]), "loaded")).toEqual({
      revision: "theirs",
      paths: ["content/pages/about.json"],
    });
  });

  it("says nothing of a publish that changed only the site's code, such as a nightly update", async () => {
    expect(await newerSite(store("theirs", ["package.json", "package-lock.json"]), "loaded")).toBeUndefined();
  });

  it("says the site changed where the store can't say which files", async () => {
    expect(await newerSite(store("theirs"), "loaded")).toEqual({ revision: "theirs" });
  });

  it("asks nothing of a store where nobody else publishes", async () => {
    const { latestRevision: _, ...alone } = store("theirs", ["content/site.json"]);
    expect(await newerSite(alone, "loaded")).toBeUndefined();
  });
});

describe("changesAny", () => {
  it("is true only for the files someone else changed, or any where those aren't known", () => {
    const newer = { revision: "theirs", paths: ["content/pages/about.json"] };
    expect(changesAny(newer, ["content/pages/about.json"])).toBe(true);
    expect(changesAny(newer, ["content/pages/index.json"])).toBe(false);
    expect(changesAny({ revision: "theirs" }, ["content/pages/index.json"])).toBe(true);
    expect(changesAny(undefined, ["content/pages/about.json"])).toBe(false);
  });
});
