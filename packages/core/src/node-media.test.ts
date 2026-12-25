import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCacheDir, readMediaHashes, readMediaSizes, writeImageSizes } from "./node-media.js";

describe("readMediaSizes", () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "goodfellow-media-"));
    await mkdir(join(root, "public/media/logos"), { recursive: true });
    await writeFile(
      join(root, "public/media/logos/mark.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"/>',
    );
    await writeFile(join(root, "public/media/bulletin.pdf"), "%PDF-1.4");
    await writeFile(join(root, "public/media/broken.png"), "not a png");
  });

  afterAll(() => rm(root, { recursive: true, force: true }));

  it("lists the images it can read, by address", async () => {
    expect(await readMediaSizes(root)).toEqual({ "/media/logos/mark.svg": { width: 64, height: 32 } });
  });

  it("lists videos too, so pages keep their space", async () => {
    const site = await mkdtemp(join(tmpdir(), "goodfellow-video-"));
    await mkdir(join(site, "public/media"), { recursive: true });
    const track = Buffer.alloc(92);
    track.writeUInt32BE(92, 0);
    track.write("tkhd", 4);
    track.writeUInt32BE(1280 * 65536, 84);
    track.writeUInt32BE(720 * 65536, 88);
    const inside = (type: string, content: Buffer) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(content.length + 8, 0);
      header.write(type, 4);
      return Buffer.concat([header, content]);
    };
    await writeFile(join(site, "public/media/welcome.mp4"), inside("moov", inside("trak", track)));
    expect(await readMediaSizes(site)).toEqual({ "/media/welcome.mp4": { width: 1280, height: 720 } });
    await rm(site, { recursive: true, force: true });
  });

  it("returns nothing for a site without media", async () => {
    expect(await readMediaSizes(join(root, "missing"))).toEqual({});
  });

  it("hashes every file by address, and again once one is replaced", async () => {
    const before = await readMediaHashes(root);
    expect(Object.keys(before)).toEqual(["/media/broken.png", "/media/bulletin.pdf", "/media/logos/mark.svg"]);
    expect(before["/media/bulletin.pdf"]).toMatch(/^[0-9a-f]{64}$/);
    await writeFile(join(root, "public/media/bulletin.pdf"), "%PDF-1.7 replaced");
    const after = await readMediaHashes(root);
    expect(after["/media/bulletin.pdf"]).not.toBe(before["/media/bulletin.pdf"]);
    expect(after["/media/logos/mark.svg"]).toBe(before["/media/logos/mark.svg"]);
    expect(await readMediaHashes(join(root, "missing"))).toEqual({});
  });

  it("reads a file again when it's replaced with other bytes of the same size at the same time", async () => {
    const file = join(root, "public/media/bulletin.pdf");
    // A whole second, which every file system keeps exactly.
    const time = 1_700_000_000;
    await writeFile(file, "%PDF-1.4 first");
    await utimes(file, time, time);
    const before = await readMediaHashes(root);
    await writeFile(file, "%PDF-1.4 other");
    await utimes(file, time, time);
    expect((await stat(file)).mtimeMs).toBe(time * 1000);
    expect((await readMediaHashes(root))["/media/bulletin.pdf"]).not.toBe(before["/media/bulletin.pdf"]);
  });
});

/** The start of a PNG, as far as its size: enough for `imageSize()`. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

describe("writeImageSizes", () => {
  let root: string;
  let out: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "goodfellow-sizes-"));
    out = join(root, "dist");
    await mkdir(join(root, "public/media/news"), { recursive: true });
    await writeFile(join(root, "public/media/news/hall.png"), pngHeader(1000, 500));
    await writeFile(join(root, "public/media/icon.png"), pngHeader(300, 300));
    await writeFile(
      join(root, "public/media/logo.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2000 100"/>',
    );
  });

  afterAll(() => rm(root, { recursive: true, force: true }));

  it("writes a copy of each photo at each width smaller than it, where pages list them", async () => {
    const asked: number[] = [];
    const result = await writeImageSizes(root, out, {
      resize: async (_image, width) => {
        asked.push(width);
        return new TextEncoder().encode(`${width} wide`);
      },
    });
    expect(result).toEqual({ written: 2, reused: 0, failed: [] });
    expect(asked.sort()).toEqual([480, 800]);
    expect(await readFile(join(out, "media-sizes/480/news/hall.png.webp"), "utf8")).toBe("480 wide");
    expect(await readFile(join(out, "media-sizes/800/news/hall.png.webp"), "utf8")).toBe("800 wide");
    // Copies already there are kept.
    expect(await writeImageSizes(root, out, { resize: async () => new Uint8Array() })).toEqual({
      written: 0,
      reused: 0,
      failed: [],
    });
  });

  it("copies a photo as it is where it can't be made smaller, so every address pages list is there", async () => {
    const elsewhere = join(root, "elsewhere");
    const result = await writeImageSizes(root, elsewhere, {
      resize: async () => {
        throw new Error("Unsupported image");
      },
    });
    expect(result).toEqual({ written: 2, reused: 0, failed: ["/media/news/hall.png"] });
    expect([...(await readFile(join(elsewhere, "media-sizes/800/news/hall.png.webp")))]).toEqual([
      ...pngHeader(1000, 500),
    ]);
    expect(await writeImageSizes(root, join(root, "without"))).toEqual({
      written: 2,
      reused: 0,
      failed: ["/media/news/hall.png"],
    });
  });

  describe("with a cache", () => {
    const resizer = (made: number[]) => async (_image: Uint8Array, width: number) => {
      made.push(width);
      return new TextEncoder().encode(`${width} wide`);
    };
    const refuse = async (): Promise<Uint8Array> => {
      throw new Error("made again");
    };
    const copies = async (dir: string) => (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".webp"));

    it("copies what an earlier build made, from the same photo, width, and resizer, rather than make it again", async () => {
      const cache = { dir: join(root, "cache-again"), key: "test resizer 1" };
      const made: number[] = [];
      expect(await writeImageSizes(root, join(root, "first"), { resize: resizer(made), cache })).toEqual({
        written: 2,
        reused: 0,
        failed: [],
      });
      expect(made.sort()).toEqual([480, 800]);
      expect(await copies(cache.dir)).toHaveLength(2);
      // A later build, with an empty output as every build has, makes nothing.
      const second = join(root, "second");
      expect(await writeImageSizes(root, second, { resize: refuse, cache })).toEqual({
        written: 2,
        reused: 2,
        failed: [],
      });
      expect(await readFile(join(second, "media-sizes/800/news/hall.png.webp"), "utf8")).toBe("800 wide");
      // Another resizer, or another release of it, makes them again.
      const other: number[] = [];
      await writeImageSizes(root, join(root, "third"), {
        resize: resizer(other),
        cache: { ...cache, key: "test resizer 2" },
      });
      expect(other.sort()).toEqual([480, 800]);
    });

    it("makes a changed photo's copies again", async () => {
      const site = await mkdtemp(join(tmpdir(), "goodfellow-sizes-changed-"));
      try {
        await mkdir(join(site, "public/media"), { recursive: true });
        const photo = join(site, "public/media/hall.png");
        await writeFile(photo, pngHeader(1000, 500));
        const cache = { dir: join(site, "cache"), key: "test" };
        await writeImageSizes(site, join(site, "first"), { resize: resizer([]), cache });
        // The same size, other bytes.
        const changed = pngHeader(1000, 500);
        changed[32] = 1;
        await writeFile(photo, changed);
        await utimes(photo, new Date(), new Date(Date.now() + 5000));
        const made: number[] = [];
        expect(await writeImageSizes(site, join(site, "second"), { resize: resizer(made), cache })).toMatchObject({
          reused: 0,
        });
        expect(made.sort()).toEqual([480, 800]);
      } finally {
        await rm(site, { recursive: true, force: true });
      }
    });

    it("makes a photo's copies again when it's replaced with other bytes at the same size and time", async () => {
      const site = await mkdtemp(join(tmpdir(), "goodfellow-sizes-same-time-"));
      try {
        await mkdir(join(site, "public/media"), { recursive: true });
        const photo = join(site, "public/media/hall.png");
        // A whole second, which every file system keeps exactly.
        const time = 1_700_000_000;
        await writeFile(photo, pngHeader(1000, 500));
        await utimes(photo, time, time);
        const cache = { dir: join(site, "cache"), key: "test" };
        await writeImageSizes(site, join(site, "first"), { resize: resizer([]), cache });
        const changed = pngHeader(1000, 500);
        changed[32] = 1;
        await writeFile(photo, changed);
        await utimes(photo, time, time);
        expect((await stat(photo)).mtimeMs).toBe(time * 1000);
        const made: number[] = [];
        expect(await writeImageSizes(site, join(site, "second"), { resize: resizer(made), cache })).toMatchObject({
          reused: 0,
        });
        expect(made.sort()).toEqual([480, 800]);
      } finally {
        await rm(site, { recursive: true, force: true });
      }
    });

    it("keeps each copy under the hash of the very bytes it was made from", async () => {
      const cache = { dir: join(root, "cache-snapshot"), key: "test" };
      const given: Uint8Array[] = [];
      await writeImageSizes(root, join(root, "snapshot"), {
        resize: async (image, width) => {
          given.push(image);
          return new TextEncoder().encode(`${width} wide`);
        },
        cache,
      });
      expect(given.length).toBeGreaterThan(0);
      for (const image of given) {
        const hash = createHash("sha256").update(image).digest("hex");
        for (const width of [480, 800]) {
          const name = createHash("sha256").update(`${cache.key}\n${width}\n${hash}`).digest("hex");
          expect(await readFile(join(cache.dir, `${name}.webp`), "utf8")).toBe(`${width} wide`);
        }
      }
    });

    it("never keeps a photo copied as it is, so a resizer that works next time makes its copies", async () => {
      const cache = { dir: join(root, "cache-failed"), key: "test" };
      expect(await writeImageSizes(root, join(root, "failed"), { resize: refuse, cache })).toMatchObject({
        failed: ["/media/news/hall.png"],
      });
      expect(await copies(cache.dir)).toEqual([]);
      // Nor anything at all without a resizer.
      await writeImageSizes(root, join(root, "unresized"), { cache });
      expect(await copies(cache.dir)).toEqual([]);
    });

    it("takes out copies of photos the site no longer has, and leaves what isn't a copy", async () => {
      const cache = { dir: join(root, "cache-pruned"), key: "test" };
      await mkdir(cache.dir, { recursive: true });
      const gone = join(cache.dir, `${"a".repeat(64)}.webp`);
      const other = join(cache.dir, "notes.txt");
      await writeFile(gone, "a photo since deleted");
      await writeFile(other, "someone else's");
      const long = new Date(Date.now() - 60_000);
      await utimes(gone, long, long);
      await writeImageSizes(root, join(root, "pruned"), { resize: resizer([]), cache });
      expect(await copies(cache.dir)).toHaveLength(2);
      expect(await readdir(cache.dir)).not.toContain(`${"a".repeat(64)}.webp`);
      expect(await readFile(other, "utf8")).toBe("someone else's");
    });

    it("takes out what a build stopped part way left half written, but not what one is writing now", async () => {
      const cache = { dir: join(root, "cache-partial"), key: "test" };
      await mkdir(cache.dir, { recursive: true });
      const left = `${"b".repeat(64)}.webp.4242.k3x9.partial`;
      const writing = `${"c".repeat(64)}.webp.4243.q7z1.partial`;
      await writeFile(join(cache.dir, left), "half a copy");
      await writeFile(join(cache.dir, writing), "half a copy");
      const long = new Date(Date.now() - 60_000);
      await utimes(join(cache.dir, left), long, long);
      const soon = new Date(Date.now() + 60_000);
      await utimes(join(cache.dir, writing), soon, soon);
      await writeImageSizes(root, join(root, "partial"), { resize: resizer([]), cache });
      const names = await readdir(cache.dir);
      expect(names).not.toContain(left);
      expect(names).toContain(writing);
    });
  });
});

describe("buildCacheDir", () => {
  it("is GOODFELLOW_CACHE_DIR, relative to the site, where it's set", () => {
    expect(buildCacheDir("/site", "/site/node_modules/.cache/goodfellow", {})).toBe(
      "/site/node_modules/.cache/goodfellow",
    );
    expect(dirname(buildCacheDir("/site", "/elsewhere", { GOODFELLOW_CACHE_DIR: ".goodfellow-cache" }))).toBe(
      "/site/.goodfellow-cache",
    );
    expect(buildCacheDir("/site", "/elsewhere", { GOODFELLOW_CACHE_DIR: " " })).toBe("/elsewhere");
  });

  it("gives each site a folder of its own, so sites sharing one keep each other's copies", async () => {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-shared-cache-"));
    try {
      const env = { GOODFELLOW_CACHE_DIR: join(root, "shared-cache") };
      const sites = [join(root, "one"), join(root, "two")];
      for (const [index, site] of sites.entries()) {
        await mkdir(join(site, "public/media"), { recursive: true });
        // Photos of their own, so each site's copies are named differently.
        await writeFile(join(site, "public/media/hall.png"), pngHeader(1000 + index, 500));
      }
      const caches = sites.map((site) => ({ dir: join(buildCacheDir(site, "/unused", env), "images"), key: "test" }));
      expect(caches[0]?.dir).not.toBe(caches[1]?.dir);
      const resize = async (_image: Uint8Array, width: number) => new TextEncoder().encode(`${width} wide`);
      for (const [index, site] of sites.entries()) {
        await writeImageSizes(site, join(site, "dist"), { resize, cache: caches[index] });
      }
      // The first site's next build still finds what it made, though the second built since.
      const again = await writeImageSizes(sites[0] as string, join(root, "again"), {
        resize: async () => {
          throw new Error("made again");
        },
        cache: caches[0],
      });
      expect(again).toEqual({ written: 2, reused: 2, failed: [] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
