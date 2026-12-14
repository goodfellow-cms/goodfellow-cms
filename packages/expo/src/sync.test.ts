import type { ApiManifest } from "@goodfellow-cms/core/content-api";
import { describe, expect, it } from "vitest";
import {
  apiAddress,
  type ContentStorage,
  findPage,
  isContentName,
  isKeptName,
  isSitePath,
  keptMedia,
  loadPage,
  MANIFEST_FILE,
  mediaAddresses,
  memoryStorage,
  readKeptMedia,
  readManifest,
  readSearchFile,
  readSiteFiles,
  readsContent,
  redirectAddress,
  redirectFor,
  siteAddress,
  syncSite,
} from "./sync.js";

const SITE = "https://parish.example/";

/** A site's content API as files, which tests change between syncs, served by a fake of its address. */
function fakeSite() {
  const files = new Map<string, string>();
  const requests: string[] = [];
  let online = true;
  const put = (name: string, value: unknown) => files.set(name, JSON.stringify(value));
  const file = (name: string) => ({ file: name, hash: `${name}#${files.get(name)?.length ?? 0}` });
  const manifest = (extra: Partial<ApiManifest> = {}) => {
    const pages = [...files.keys()]
      .filter((name) => name.startsWith("pages/"))
      .map((name) => {
        const path = name === "pages/index.json" ? "/" : `/${name.slice("pages/".length, -".json".length)}`;
        return { ...file(name), path, language: "en" };
      });
    put("manifest.json", {
      version: 1,
      goodfellow: "0.6.0",
      content: { page: 1 },
      base: "/",
      mainLanguage: "en",
      languages: {
        en: {
          site: file("site.json"),
          collections: file("collections.json"),
          header: file("header.json"),
          footer: file("footer.json"),
        },
      },
      pages,
      blocks: ["Heading"],
      ...extra,
    } satisfies ApiManifest);
  };
  put("site.json", { version: 1, language: "en", settings: { title: "Parish" }, menus: {}, pages: [] });
  put("collections.json", { version: 1, language: "en", collections: [] });
  put("header.json", { version: 1, language: "en", data: { content: [] }, richText: {} });
  put("footer.json", { version: 1, language: "en", data: { content: [] }, richText: {} });
  put("pages/index.json", { path: "/", data: { content: [{ type: "Image", props: { src: "/media/church.jpg" } }] } });
  put("pages/about.json", {
    path: "/about",
    data: { content: [{ type: "Video", props: { file: "/media/tour.mp4" } }] },
  });
  manifest();
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    if (!online) throw new TypeError("Network request failed");
    const name = url.startsWith(`${SITE}api/`) ? url.slice(`${SITE}api/`.length) : undefined;
    const text = name && files.get(name);
    return text ? new Response(text) : new Response("Not found", { status: 404 });
  }) as typeof fetch;
  return {
    files,
    requests,
    put,
    manifest,
    fetch: fetcher,
    offline: () => {
      online = false;
    },
  };
}

/** Memory storage that downloads media too, recording what it downloaded. */
function storageWithMedia(): ContentStorage & { files: Map<string, string>; downloaded: string[] } {
  const storage = memoryStorage();
  const downloaded: string[] = [];
  return {
    ...storage,
    downloaded,
    download: async (url, name) => {
      downloaded.push(url);
      storage.files.set(name, url);
      return `file:///${name}`;
    },
    fileUri: async (name) => (storage.files.has(name) ? `file:///${name}` : undefined),
  };
}

/**
 * Storage on a case-insensitive file system, as a phone's can be: `About.json` and `about.json` are one file, listed
 * by the name it was first written with.
 */
function caseInsensitiveStorage(): ContentStorage & { has(name: string): boolean } {
  const files = new Map<string, { name: string; text: string }>();
  const key = (name: string) => name.toLowerCase();
  return {
    has: (name) => files.has(key(name)),
    read: async (name) => files.get(key(name))?.text,
    write: async (name, text) => {
      files.set(key(name), { name: files.get(key(name))?.name ?? name, text });
    },
    remove: async (name) => {
      files.delete(key(name));
    },
    list: async () => [...files.values()].map((file) => file.name),
    download: async (url, name) => {
      files.set(key(name), { name: files.get(key(name))?.name ?? name, text: url });
      return `file:///${name}`;
    },
    fileUri: async (name) => (files.has(key(name)) ? `file:///${name}` : undefined),
  };
}

describe("syncSite", () => {
  it("keeps every file the manifest lists, and the pictures they show, but not videos", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result.problem).toBeUndefined();
    expect([...storage.files.keys()].sort()).toEqual(
      [
        "collections.json",
        "footer.json",
        "header.json",
        MANIFEST_FILE,
        "media/church.jpg",
        "pages/about.json",
        "pages/index.json",
        "site.json",
      ].sort(),
    );
    expect(storage.downloaded).toEqual(["https://parish.example/media/church.jpg"]);
  });

  it("downloads a picture again once the site replaces it at the same address", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    // A manifest from before media hashes: the picture is kept, and nothing is downloaded twice.
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    site.manifest({ media: { "/media/church.jpg": "a" } });
    storage.downloaded.length = 0;
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.downloaded).toEqual([]);
    // The same hash again keeps it; a new one downloads it again.
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.downloaded).toEqual([]);
    site.manifest({ media: { "/media/church.jpg": "b" } });
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.downloaded).toEqual(["https://parish.example/media/church.jpg"]);
    expect(result.changed).toContain("media/church.jpg");
    expect(result.removed).not.toContain("media/church.jpg");
  });

  it("tries a replaced picture again next time when its download fails", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    site.manifest({ media: { "/media/church.jpg": "a" } });
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    const download = storage.download;
    storage.download = async () => {
      throw new Error("offline");
    };
    site.manifest({ media: { "/media/church.jpg": "b" } });
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(JSON.parse(storage.files.get(MANIFEST_FILE) ?? "{}").media).toEqual({ "/media/church.jpg": "a" });
    storage.download = download;
    storage.downloaded.length = 0;
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.downloaded).toEqual(["https://parish.example/media/church.jpg"]);
    expect(JSON.parse(storage.files.get(MANIFEST_FILE) ?? "{}").media).toEqual({ "/media/church.jpg": "b" });
  });

  it("downloads only what changed, and removes what the site no longer has", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    site.requests.length = 0;
    site.put("pages/about.json", { path: "/about", data: { content: [] }, extra: "changed" });
    site.files.delete("pages/index.json");
    site.manifest();
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result.changed).toEqual(["pages/about.json"]);
    expect(result.removed.sort()).toEqual(["media/church.jpg", "pages/index.json"]);
    expect(site.requests).toEqual([`${SITE}api/manifest.json`, `${SITE}api/pages/about.json`]);
    expect(storage.files.has("pages/index.json")).toBe(false);
  });

  it("keeps ahead only the pages it's asked to, and loads the rest when they're opened", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    const { manifest } = await syncSite({ site: SITE, storage, fetch: site.fetch, keep: (page) => page.path === "/" });
    expect(storage.files.has("pages/about.json")).toBe(false);
    const page = await loadPage({ site: SITE, storage, fetch: site.fetch }, manifest as ApiManifest, "/about/");
    expect(page?.path).toBe("/about");
    expect(storage.files.has("pages/about.json")).toBe(true);
  });

  it("downloads a kept page again where it can't be read, and reads no corrupt site files", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    const { manifest } = await syncSite({ site: SITE, storage, fetch: site.fetch });
    storage.files.set("pages/about.json", "{ not JSON");
    const page = await loadPage({ site: SITE, storage, fetch: site.fetch }, manifest as ApiManifest, "/about");
    expect(page?.path).toBe("/about");
    storage.files.set("site.json", "{ not JSON");
    expect(await readSiteFiles(storage, manifest as ApiManifest)).toBeUndefined();
    storage.files.set(MANIFEST_FILE, "{ not JSON");
    expect(await readManifest(storage)).toBeUndefined();
  });

  it("keeps its copy offline, and when the site's content is newer than the app reads", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    const first = await syncSite({ site: SITE, storage, fetch: site.fetch });
    site.manifest({ content: { page: 999 } });
    const newer = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(newer.problem).toBe("newer-content");
    expect(newer.manifest).toEqual(first.manifest);
    site.offline();
    const offline = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(offline.problem).toBe("offline");
    expect(offline.manifest).toEqual(first.manifest);
    expect(storage.files.has("pages/index.json")).toBe(true);
  });

  it("leaves its copy as it was when a download fails part way", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    const first = await syncSite({ site: SITE, storage, fetch: site.fetch });
    const before = new Map(storage.files);
    site.put("pages/index.json", { path: "/", data: { content: [] }, extra: "changed" });
    site.put("pages/about.json", { path: "/about", data: { content: [] }, extra: "changed" });
    site.manifest();
    // The manifest names the new about page, which the site can't give.
    site.files.delete("pages/about.json");
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result).toMatchObject({ problem: "offline", changed: [], removed: [] });
    expect(result.manifest).toEqual(first.manifest);
    expect(storage.files).toEqual(before);
  });

  it("says when the site has no content API", async () => {
    const site = fakeSite();
    site.files.delete("manifest.json");
    const result = await syncSite({ site: SITE, storage: memoryStorage(), fetch: site.fetch });
    expect(result.problem).toBe("no-api");
  });

  it("follows no manifest that names a file outside the app's copy, and keeps the copy it has", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    const kept = new Map(storage.files);
    for (const file of [
      "../outside.json",
      "./manifest.json",
      "pages/..",
      "pages\\..\\x.json",
      "pages/%2e%2e/x.json",
      "c:/x.json",
      // The manifest's own name in another case, which a case-insensitive file system reads as the same file.
      "Manifest.json",
      "MANIFEST.JSON",
      // A text file where the app keeps pictures, which could take one's place or be removed as one no page shows.
      "media/church.jpg",
      "Media/x.json",
      // A folder in the manifest's or the pictures' place, which would leave no room for them.
      "manifest.json/a.json",
      "Manifest.json/a.json",
      "media",
      "Media",
    ]) {
      site.put(file, { path: "/x", data: { content: [] } });
      site.manifest({
        pages: [{ file, hash: "x", path: "/x", language: "en" }],
      });
      const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
      expect(result.problem, file).toBe("no-api");
      expect(storage.files, file).toEqual(kept);
      // Nor is such a page asked for or kept when it's opened.
      const manifest = JSON.parse(site.files.get("manifest.json") ?? "{}") as ApiManifest;
      expect(await loadPage({ site: SITE, storage, fetch: site.fetch }, manifest, "/x"), file).toBeUndefined();
      expect(storage.files, file).toEqual(kept);
    }
  });

  it("follows no manifest naming files a phone can't keep side by side, and keeps the copy it has", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    const kept = new Map(storage.files);
    for (const files of [
      // The same file on a case-insensitive file system.
      ["pages/news.json", "pages/News.json"],
      // A file where another needs a folder.
      ["pages/news.json", "pages/news.json/a.json"],
      ["pages/news", "pages/news/a.json"],
      ["pages/News", "pages/news/a.json"],
    ]) {
      site.manifest({
        pages: files.map((file, index) => ({ file, hash: file, path: `/x${index}`, language: "en" })),
      });
      for (const file of files) site.put(file, { path: "/x", data: { content: [] } });
      const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
      expect(result.problem, files.join()).toBe("no-api");
      expect(storage.files, files.join()).toEqual(kept);
      for (const file of files) site.files.delete(file);
    }
  });

  it("keeps a page and a picture renamed by case alone on a case-insensitive file system", async () => {
    const site = fakeSite();
    site.files.delete("pages/about.json");
    site.put("pages/About.json", {
      path: "/About",
      data: { content: [{ type: "Image", props: { src: "/media/Bell.jpg" } }] },
    });
    site.manifest();
    const storage = caseInsensitiveStorage();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(await storage.list()).toContain("pages/About.json");
    expect(await storage.list()).toContain("media/Bell.jpg");
    site.files.delete("pages/About.json");
    site.put("pages/about.json", {
      path: "/about",
      data: { content: [{ type: "Image", props: { src: "/media/bell.jpg" } }] },
    });
    site.manifest();
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result.problem).toBeUndefined();
    expect(await storage.read("pages/about.json")).toContain('"/about"');
    expect(await storage.fileUri?.("media/bell.jpg")).toBe("file:///media/bell.jpg");
    expect(await storage.list()).toContain("media/bell.jpg");
  });

  it("keeps an unrelated old page when writing its replacement fails", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    site.files.delete("pages/about.json");
    site.put("pages/news.json", { path: "/news", data: { content: [] } });
    site.manifest();
    const write = storage.write;
    storage.write = async (name, text) => {
      if (name === "pages/news.json") throw new Error("disk full");
      await write(name, text);
    };
    await expect(syncSite({ site: SITE, storage, fetch: site.fetch })).rejects.toThrow("disk full");
    const kept = await readManifest(storage);
    expect(kept).toBeDefined();
    site.offline();
    expect(await loadPage({ site: SITE, storage, fetch: site.fetch }, kept as ApiManifest, "/about")).toBeDefined();
  });

  it("restores a conflicting old page when writing its case-renamed replacement fails", async () => {
    const site = fakeSite();
    site.files.delete("pages/about.json");
    site.put("pages/About.json", { path: "/About", data: { content: [] } });
    site.manifest();
    const storage = caseInsensitiveStorage();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    site.files.delete("pages/About.json");
    site.put("pages/about.json", { path: "/about", data: { content: [] } });
    site.manifest();
    const write = storage.write;
    let failReplacement = true;
    storage.write = async (name, text) => {
      if (failReplacement && name === "pages/about.json") throw new Error("disk full");
      await write(name, text);
    };
    await expect(syncSite({ site: SITE, storage, fetch: site.fetch })).rejects.toThrow("disk full");
    const kept = await readManifest(storage);
    expect(kept).toBeDefined();
    expect(await storage.list()).toContain("pages/About.json");
    const offline = (() => Promise.reject(new TypeError("offline"))) as typeof fetch;
    expect(await loadPage({ site: SITE, storage, fetch: offline }, kept as ApiManifest, "/About")).toMatchObject({
      path: "/About",
    });
    // A later sync once storage recovers replaces the old page cleanly.
    failReplacement = false;
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result.problem).toBeUndefined();
    expect(await storage.list()).toContain("pages/about.json");
    expect(await storage.read("pages/about.json")).toContain('"/about"');
  });

  it("keeps no picture whose address leads out of the media folder", async () => {
    const site = fakeSite();
    site.put("pages/index.json", {
      path: "/",
      data: { content: [{ type: "Image", props: { src: "/media/../manifest.png" } }] },
    });
    site.manifest();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.downloaded).toEqual([]);
  });

  it("keeps unrelated old media on disk until new media downloads finish", async () => {
    const site = fakeSite();
    site.put("pages/about.json", {
      path: "/about",
      data: { content: [{ type: "Image", props: { src: "/media/a.jpg" } }] },
    });
    site.manifest();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.files.has("media/a.jpg")).toBe(true);

    site.put("pages/about.json", {
      path: "/about",
      data: { content: [{ type: "Image", props: { src: "/media/new-photo.jpg" } }] },
    });
    site.manifest();
    let oldPresentDuringDownload = false;
    const origDownload = storage.download;
    if (!origDownload) throw new Error("No download");
    storage.download = async (url, name) => {
      if (name === "media/new-photo.jpg") oldPresentDuringDownload = storage.files.has("media/a.jpg");
      return origDownload(url, name);
    };
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(oldPresentDuringDownload).toBe(true);
    expect(storage.files.has("media/a.jpg")).toBe(false);
    expect(storage.files.has("media/new-photo.jpg")).toBe(true);
  });
});

describe("names an earlier release kept", () => {
  it("are left alone, so a store that refuses them doesn't stop every sync", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    // An earlier release kept a picture by its address as it was, escapes and all.
    storage.files.set("media/caf%C3%A9.jpg", "kept");
    const remove = storage.remove;
    storage.remove = async (name) => {
      if (!isKeptName(name)) throw new Error(`Not a file the app keeps: ${name}`);
      await remove(name);
    };
    const result = await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(result.problem).toBeUndefined();
    expect(storage.files.get("media/caf%C3%A9.jpg")).toBe("kept");
  });
});

describe("kept names", () => {
  it("are plain paths within the copy, never the manifest's own", () => {
    expect(isKeptName("pages/about.json")).toBe(true);
    expect(isKeptName("es/site.json")).toBe(true);
    for (const name of [
      "",
      "/x.json",
      "x/",
      "..",
      ".",
      "a//b",
      "a\\b",
      "a%2fb",
      "a:b",
      "a\nb",
      "pages/a#b.json",
      "a?b",
      MANIFEST_FILE,
      "Manifest.json",
      "MANIFEST.JSON",
      "manifeſt.json",
      "ｍanifest.json",
      "manifest.json/a.json",
      "Manifest.json/a.json",
      5,
    ]) {
      expect(isKeptName(name), String(name)).toBe(false);
    }
  });

  it("of content files are never in the media folder, in any case", () => {
    expect(isContentName("pages/media/about.json")).toBe(true);
    expect(isContentName("media.json")).toBe(true);
    expect(isKeptName("media/church.jpg")).toBe(true);
    for (const name of [
      "media",
      "Media",
      "media/church.jpg",
      "Media/x.json",
      "MEDIA/x.json",
      "ｍedia/x.json",
      "Manifest.json",
      "../x.json",
    ]) {
      expect(isContentName(name), name).toBe(false);
    }
  });

  it("are asked for under the site's /api/ only", () => {
    expect(apiAddress("https://parish.example/site/", "pages/about.json")).toBe(
      "https://parish.example/site/api/pages/about.json",
    );
    expect(() => apiAddress(SITE, "../admin/index.html")).toThrow();
    expect(() => apiAddress(SITE, "//other.example/x.json")).toThrow();
  });

  it("read a language's files only where the manifest lists that language", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    const { manifest } = await syncSite({ site: SITE, storage, fetch: site.fetch });
    if (!manifest) throw new Error("No manifest");
    // `constructor` isn't a language the manifest lists, so the main language's files are read.
    expect((await readSiteFiles(storage, manifest, "constructor"))?.site.settings.title).toBe("Parish");
  });
});

describe("search indexes", () => {
  /** A manifest naming `name` as English's search index. */
  const withIndex = (site: ReturnType<typeof fakeSite>, name: string) => {
    site.manifest();
    const manifest = JSON.parse(site.files.get("manifest.json") ?? "{}") as ApiManifest;
    const english = manifest.languages.en;
    if (english) english.search = { file: name, hash: `${name}#${site.files.get(name)?.length ?? 0}` };
    site.files.set("manifest.json", JSON.stringify(manifest));
  };
  const index = (text: string, title = "Home") => ({
    version: 1,
    language: "en",
    documents: [{ path: "/", title, text }],
  });

  it("are kept and read back, a changed one replacing the one before by its new name", async () => {
    const site = fakeSite();
    const storage = storageWithMedia();
    // A page titled with a picture's address, which the index holds as words.
    site.put("search/en.aaaaaaaaaaaaaaaa.json", index("We grow apples.", "/media/never.jpg"));
    withIndex(site, "search/en.aaaaaaaaaaaaaaaa.json");
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    const manifest = (await readManifest(storage)) as ApiManifest;
    expect((await readSearchFile(storage, manifest, "en"))?.documents[0]?.text).toContain("apples");
    // An index holds pages' words, never pictures to download.
    expect(storage.downloaded).not.toContain("https://parish.example/media/never.jpg");

    site.files.delete("search/en.aaaaaaaaaaaaaaaa.json");
    site.put("search/en.bbbbbbbbbbbbbbbb.json", index("We grow pears."));
    withIndex(site, "search/en.bbbbbbbbbbbbbbbb.json");
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(storage.files.has("search/en.aaaaaaaaaaaaaaaa.json")).toBe(false);
    const next = (await readManifest(storage)) as ApiManifest;
    expect((await readSearchFile(storage, next, "en"))?.documents[0]?.text).toBe("We grow pears.");
  });

  it("aren't read where the site has none, or one of a version the app doesn't know", async () => {
    const site = fakeSite();
    const storage = memoryStorage();
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(await readSearchFile(storage, (await readManifest(storage)) as ApiManifest, "en")).toBeUndefined();
    site.put("search/en.cccccccccccccccc.json", { ...index("Later"), version: 2 });
    withIndex(site, "search/en.cccccccccccccccc.json");
    await syncSite({ site: SITE, storage, fetch: site.fetch });
    expect(await readSearchFile(storage, (await readManifest(storage)) as ApiManifest, "en")).toBeUndefined();
  });
});

describe("the app's copy", () => {
  it("reads content only of the versions the app knows", () => {
    expect(readsContent({ version: 1, content: { page: 1 } })).toBe(true);
    expect(readsContent({ version: 1, content: { page: 999 } })).toBe(false);
    expect(readsContent({ version: 2 as 1, content: {} })).toBe(false);
  });

  it("finds pages with or without a trailing slash, and Page not found for others", () => {
    const pages = [
      { path: "/", file: "pages/index.json", hash: "a", language: "en" },
      { path: "/about", file: "pages/about.json", hash: "b", language: "en" },
      { path: "/404", file: "pages/404.json", hash: "c", language: "en" },
    ];
    const manifest = { pages } as ApiManifest;
    expect(findPage(manifest, "/about/")?.file).toBe("pages/about.json");
    expect(findPage(manifest, "/missing")?.file).toBe("pages/404.json");
  });

  it("follows the site's redirects, as the website does", () => {
    const pages = [
      { path: "/", file: "pages/index.json", hash: "a", language: "en" },
      { path: "/about", file: "pages/about.json", hash: "b", language: "en" },
      { path: "/404", file: "pages/404.json", hash: "c", language: "en" },
    ];
    const manifest = {
      pages,
      redirects: [
        { from: "/who-we-are", to: "/about-us#history" },
        { from: "/about-us", to: "/about" },
        { from: "/visit", to: "https://example.org/visit" },
        { from: "/round", to: "/and-round" },
        { from: "/and-round", to: "/round" },
      ],
    } as ApiManifest;
    // An old address opens the page it leads to, through a redirect that moved again.
    expect(findPage(manifest, "/who-we-are/")?.file).toBe("pages/about.json");
    expect(redirectFor(manifest, "/who-we-are?from=mail")).toBe("/about");
    expect(redirectFor(manifest, "/about-us")).toBe("/about");
    // Another site's address is the app's to open in the browser.
    expect(redirectFor(manifest, "/visit")).toBe("https://example.org/visit");
    expect(findPage(manifest, "/visit")?.file).toBe("pages/404.json");
    // Pages, and addresses that aren't redirected, stay as they are, and a circle ends.
    expect(redirectFor(manifest, "/about")).toBeUndefined();
    expect(redirectFor(manifest, "/missing")).toBeUndefined();
    expect(findPage(manifest, "/round")?.file).toBe("pages/404.json");
    expect(findPage({ pages } as ApiManifest, "/who-we-are")?.file).toBe("pages/404.json");
  });

  it("takes an address starting with two slashes for another site's", () => {
    expect(isSitePath("/about")).toBe(true);
    expect(isSitePath("/")).toBe(true);
    // Browsers read both as another site's address, though they start with a slash.
    expect(isSitePath("//other.example/about")).toBe(false);
    expect(isSitePath("/\\other.example/about")).toBe(false);
    expect(isSitePath("https://other.example/about")).toBe(false);
    const manifest = {
      pages: [{ path: "/other.example/about", file: "pages/sneaky.json", hash: "a" }],
      redirects: [{ from: "/elsewhere", to: "//other.example/about" }],
    } as ApiManifest;
    expect(redirectFor(manifest, "/elsewhere")).toBe("//other.example/about");
    expect(findPage(manifest, "/elsewhere")).toBeUndefined();
  });

  it("opens a redirect to another site at its web address, read against the site's own", () => {
    expect(redirectAddress(SITE, "//other.example/about")).toBe("https://other.example/about");
    expect(redirectAddress(SITE, "/\\other.example/about")).toBe("https://other.example/about");
    expect(redirectAddress(SITE, "https://other.example/about?x#y")).toBe("https://other.example/about?x#y");
    expect(redirectAddress(SITE, "mailto:office@example.org")).toBeUndefined();
    expect(redirectAddress(SITE, "javascript:alert(1)")).toBeUndefined();
  });

  it("reads only the media it may keep, passing over names an earlier release kept", () => {
    expect(keptMedia(["media/a.jpg", "media/a:b.jpg", "media/x%2Fy.png", "site.json", "media/sub/c.png"])).toEqual([
      "media/a.jpg",
      "media/sub/c.png",
    ]);
  });

  it("reads kept media past names an earlier release kept that the store now refuses", async () => {
    const storage = memoryStorage();
    await storage.write("media/a.jpg", "a");
    await storage.write("media/a:b.jpg", "b");
    await storage.write("site.json", "{}");
    storage.fileUri = async (name) => {
      if (name.includes(":")) throw new Error(`refused ${name}`);
      return `file:///kept/${name}`;
    };
    expect([...(await readKeptMedia(storage))]).toEqual([["/media/a.jpg", "file:///kept/media/a.jpg"]]);
  });

  it("keeps the pictures a file shows, never other media", () => {
    expect(
      mediaAddresses('{"src":"/media/a.jpg","file":"/media/b.pdf","video":"/media/c.mp4","x":"/media/d.svg?x"}'),
    ).toEqual(["/media/a.jpg", "/media/d.svg"]);
  });

  it("opens addresses on the site with its base path", () => {
    expect(siteAddress("https://name.github.io/site/", { base: "/site/" }, "/about")).toBe(
      "https://name.github.io/site/about",
    );
    expect(siteAddress(SITE, { base: "/" }, "/media/a.jpg")).toBe("https://parish.example/media/a.jpg");
    expect(siteAddress(SITE, undefined, "https://other.example/")).toBe("https://other.example/");
  });

  it("keeps a manifest's base path from putting another host in the site's addresses", () => {
    for (const base of ["@other.example/", "/@other.example", "//other.example/", "/../", "/a b/", "site/"]) {
      expect(new URL(siteAddress(SITE, { base }, "/about")).host, base).toBe("parish.example");
      expect(siteAddress(SITE, { base }, "/about"), base).toBe("https://parish.example/about");
    }
  });
});
