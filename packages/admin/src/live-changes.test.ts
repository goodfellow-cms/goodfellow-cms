import type { ContentStore } from "@goodfellow-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changesAny, LATEST_CHECK_INTERVAL, type NewerSite, newerSite, watchNewerSite } from "./live-changes.js";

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

describe("watchNewerSite", () => {
  /** A store whose answers come only when the test gives them, in the order it chooses. */
  function slowStore() {
    const asked: Array<(revision: string) => void> = [];
    const slow: ContentStore = {
      ...store("loaded"),
      latestRevision: () => new Promise<string>((resolve) => asked.push(resolve)),
      changedPaths: async () => ["content/pages/about.json"],
    };
    return { slow, asked };
  }
  const watching = (target: ContentStore) => {
    const found: Array<NewerSite | undefined> = [];
    const watcher = watchNewerSite(target, "loaded", {
      busy: () => false,
      shown: () => true,
      found: (newer) => found.push(newer),
    });
    return { watcher, found };
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps what the latest check found, whichever finishes first, with one check waiting", async () => {
    const { slow, asked } = slowStore();
    const { watcher, found } = watching(slow);
    await vi.advanceTimersByTimeAsync(LATEST_CHECK_INTERVAL);
    await vi.advanceTimersByTimeAsync(6000);
    watcher.shown();
    expect(asked).toHaveLength(2);
    asked[1]?.("loaded");
    await vi.advanceTimersByTimeAsync(0);
    asked[0]?.("theirs");
    await vi.advanceTimersByTimeAsync(0);
    expect(found).toEqual([undefined]);
    expect(vi.getTimerCount()).toBe(1);
    watcher.stop();
  });

  it("asks soon after the tab comes back just after a check, not a minute later", async () => {
    const { slow, asked } = slowStore();
    const { watcher } = watching(slow);
    await vi.advanceTimersByTimeAsync(LATEST_CHECK_INTERVAL);
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    watcher.shown();
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked).toHaveLength(2);
    watcher.stop();
  });
});
