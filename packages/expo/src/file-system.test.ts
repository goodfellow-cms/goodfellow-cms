import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * expo-file-system's files, faked in memory by address. Addresses are read as a file system reads paths, `.` and
 * `..` included, and `readsPart` stands in for a phone's file system that reads a name differently from the app.
 */
const fake = vi.hoisted(() => {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const state = {
    readsPart: (part: string) => part,
    /** Where a download lands, given where it was asked to go. */
    downloadsTo: (uri: string) => uri,
  };
  type Part = string | { uri: string };
  const address = (parts: Part[], folder: boolean) => {
    const [first, ...rest] = parts;
    let path = typeof first === "string" ? first : (first?.uri ?? "");
    for (const part of rest) {
      const text = typeof part === "string" ? state.readsPart(part) : part.uri;
      path = `${path.replace(/\/$/, "")}/${text}`;
    }
    const href = new URL(path).href;
    return folder ? (href.endsWith("/") ? href : `${href}/`) : href.replace(/\/$/, "");
  };
  class Directory {
    readonly uri: string;
    constructor(...parts: Part[]) {
      this.uri = address(parts, true);
    }
    get exists() {
      return folders.has(this.uri) || [...files.keys()].some((uri) => uri.startsWith(this.uri));
    }
    create() {
      folders.add(this.uri);
    }
    list() {
      const names = new Set<string>();
      for (const uri of [...files.keys(), ...folders]) {
        if (uri.startsWith(this.uri) && uri !== this.uri) names.add(uri.slice(this.uri.length).split("/")[0] ?? "");
      }
      return [...names].map((name) =>
        files.has(`${this.uri}${name}`) ? new File(`${this.uri}${name}`) : new Directory(`${this.uri}${name}`),
      );
    }
  }
  class File {
    readonly uri: string;
    constructor(...parts: Part[]) {
      this.uri = address(parts, false);
    }
    get exists() {
      return files.has(this.uri);
    }
    get parentDirectory() {
      return new Directory(this.uri.slice(0, this.uri.lastIndexOf("/") + 1));
    }
    async text() {
      return files.get(this.uri) ?? "";
    }
    write(text: string) {
      files.set(this.uri, text);
    }
    delete() {
      files.delete(this.uri);
    }
    static async downloadFileAsync(url: string, destination: File) {
      const landed = new File(state.downloadsTo(destination.uri));
      files.set(landed.uri, `downloaded from ${url}`);
      return landed;
    }
  }
  return { files, folders, state, Directory, File };
});

vi.mock("expo-file-system", () => ({
  Directory: fake.Directory,
  File: fake.File,
  Paths: { document: new fake.Directory("file:///app/Documents/"), cache: new fake.Directory("file:///app/Caches/") },
}));

const { fileStorage } = await import("./file-system.js");

const DOCUMENTS = "file:///app/Documents/";

beforeEach(() => {
  fake.files.clear();
  fake.folders.clear();
  fake.state.readsPart = (part) => part;
  fake.state.downloadsTo = (uri) => uri;
  // What the app keeps beside its copy, which no name the site gives may reach.
  fake.files.set(`${DOCUMENTS}notes.json`, "the app's own");
  fake.files.set("file:///app/settings.json", "outside the documents");
});

describe("fileStorage", () => {
  it("keeps the copy in its folder of the app's documents", async () => {
    const storage = fileStorage();
    await storage.write("manifest.json", "{}");
    await storage.write("pages/about.json", "about");
    expect(fake.files.get(`${DOCUMENTS}goodfellow/pages/about.json`)).toBe("about");
    expect(await storage.read("pages/about.json")).toBe("about");
    expect((await storage.list()).sort()).toEqual(["manifest.json", "pages/about.json"]);
    await storage.remove("pages/about.json");
    expect(await storage.read("pages/about.json")).toBeUndefined();
    expect(await storage.download?.("https://parish.example/media/a.jpg", "media/a.jpg")).toBe(
      `${DOCUMENTS}goodfellow/media/a.jpg`,
    );
    expect(await storage.fileUri?.("media/a.jpg")).toBe(`${DOCUMENTS}goodfellow/media/a.jpg`);
  });

  it("touches no file outside its folder, nor the folder itself, by any name", async () => {
    const storage = fileStorage();
    const before = new Map(fake.files);
    for (const name of ["..", ".", "/", "", "../notes.json", "a/../../notes.json", "..\\notes.json", "%2e%2e/x"]) {
      await expect(storage.read(name), name).rejects.toThrow();
      await expect(storage.write(name, "x"), name).rejects.toThrow();
      await expect(storage.remove(name), name).rejects.toThrow();
      await expect(storage.download?.("https://parish.example/x", name), name).rejects.toThrow();
      await expect(storage.fileUri?.(name), name).rejects.toThrow();
    }
    expect(fake.files).toEqual(before);
  });

  it("checks each file's address once the phone's file system has read its name", async () => {
    const storage = fileStorage();
    // A file system that takes a name the app counts as plain for its parent folder.
    fake.state.readsPart = (part) => (part === "up" ? ".." : part);
    const before = new Map(fake.files);
    await expect(storage.remove("up/notes.json")).rejects.toThrow();
    await expect(storage.write("up/notes.json", "replaced")).rejects.toThrow();
    await expect(storage.read("up/notes.json")).rejects.toThrow();
    await expect(storage.fileUri?.("up")).rejects.toThrow();
    expect(fake.files).toEqual(before);
  });

  it("shows a downloaded picture only from the file it asked for", async () => {
    const storage = fileStorage();
    // A download that lands somewhere else, such as by a name the server gave.
    fake.state.downloadsTo = () => `${DOCUMENTS}notes.json`;
    await expect(storage.download?.("https://parish.example/media/a.jpg", "media/a.jpg")).rejects.toThrow();
  });

  it("takes any folder within the app's documents, never the documents folder or one outside it", async () => {
    for (const folder of ["parish/app", "goodfellow/", "/goodfellow", "a:b", "100%", "manifest.json", "a//b"]) {
      expect(() => fileStorage(folder), folder).not.toThrow();
    }
    await fileStorage("goodfellow/").write("site.json", "{}");
    expect(fake.files.get(`${DOCUMENTS}goodfellow/site.json`)).toBe("{}");
    for (const folder of ["", ".", "..", "../outside", "a/../..", "/", "//"]) {
      expect(() => fileStorage(folder), folder).toThrow();
    }
  });
});
