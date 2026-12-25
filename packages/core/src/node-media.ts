import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  CACHE_DIR_VARIABLE,
  IMAGE_WIDTHS,
  type ImageSize,
  imageSize,
  imageVariantPath,
  imageWidths,
  MEDIA_DIR,
  mediaKind,
} from "./index.js";
import { videoSize } from "./video-size.js";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg)$/i;

/** Enough of a file to find its size, unless a JPEG has a large block of details before its frame. */
const HEADER_BYTES = 64 * 1024;

const cache = new Map<string, { modified: number; size: ImageSize | undefined }>();

async function readHeader(file: string, length: number): Promise<Uint8Array> {
  const handle = await open(file, "r");
  try {
    const buffer = new Uint8Array(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function sizeOfVideo(file: string): Promise<ImageSize | undefined> {
  const handle = await open(file, "r");
  try {
    return await videoSize(async (start, length) => {
      const buffer = new Uint8Array(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      return buffer.subarray(0, bytesRead);
    });
  } finally {
    await handle.close();
  }
}

async function sizeOfImage(file: string, bytes: number): Promise<ImageSize | undefined> {
  const size = imageSize(await readHeader(file, HEADER_BYTES));
  return !size && bytes > HEADER_BYTES ? imageSize(await readHeader(file, bytes)) : size;
}

async function sizeOf(file: string): Promise<ImageSize | undefined> {
  const { mtimeMs, size: bytes } = await stat(file);
  const cached = cache.get(file);
  if (cached?.modified === mtimeMs) return cached.size;
  const size = await (mediaKind(file) === "video" ? sizeOfVideo(file) : sizeOfImage(file, bytes));
  cache.set(file, { modified: mtimeMs, size });
  return size;
}

/**
 * The sizes of the images and videos in a site's `public/media/`, by address
 * (`/media/photo.jpg`). Files are only read again once they've changed.
 */
export async function readMediaSizes(root: string): Promise<Record<string, ImageSize>> {
  const dir = join(root, MEDIA_DIR);
  let files: string[];
  try {
    files = (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && (IMAGE_EXTENSIONS.test(entry.name) || mediaKind(entry.name) === "video"))
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return {};
  }
  const sizes: Record<string, ImageSize> = {};
  await Promise.all(
    files.map(async (file) => {
      const size = await sizeOf(file).catch(() => undefined);
      if (size) sizes[`/${relative(join(root, "public"), file).split(sep).join("/")}`] = size;
    }),
  );
  return sizes;
}

const hashes = new Map<string, { stamp: string; hash: string }>();

/** A file's SHA-256 in hex, read a piece at a time. */
async function hashFile(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

/**
 * A file's SHA-256, read again only once the file has changed: by its size and
 * its change time as well as its modification time, since a file replaced with
 * other bytes can keep its modification time (copied with it, or set back),
 * while writing it, and setting its times, change its change time.
 */
async function keptHash(file: string): Promise<string> {
  const { mtimeMs, ctimeMs, size } = await stat(file);
  const stamp = `${mtimeMs} ${ctimeMs} ${size}`;
  let cached = hashes.get(file);
  if (cached?.stamp !== stamp) {
    cached = { stamp, hash: await hashFile(file) };
    hashes.set(file, cached);
  }
  return cached.hash;
}

/**
 * A SHA-256 hash of each file in a site's `public/media/`, by address
 * (`/media/photo.jpg`), which the content API's manifest lists, so an app
 * downloads a file replaced at the same address again. Files are only read
 * again once they've changed.
 */
export async function readMediaHashes(root: string): Promise<Record<string, string>> {
  const dir = join(root, MEDIA_DIR);
  let files: string[];
  try {
    files = (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return {};
  }
  const found: Record<string, string> = {};
  // One file at a time, streamed, so a library of large videos never sits in memory at once.
  for (const file of files) {
    try {
      found[`/${relative(join(root, "public"), file).split(sep).join("/")}`] = await keptHash(file);
    } catch {
      // A file that can't be read is left out, and an app keeps the copy it has.
    }
  }
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Makes a copy of an image `width` wide, in the image's own format, such as with sharp. */
export type ImageResizer = (image: Uint8Array, width: number) => Promise<Uint8Array>;

/** What sharp's module gives that `sharpImageResizer()` uses, so core needn't depend on it. */
export interface SharpModule {
  (
    input: Uint8Array,
  ): {
    rotate(): {
      resize(options: { width: number }): { webp(options: { quality: number }): { toBuffer(): Promise<Uint8Array> } };
    };
  };
  versions: Record<string, string | undefined>;
}

/**
 * The resizer both builds make the smaller copies with: sharp, as WebP at
 * quality 80, turned as each photo's details say and without them. Its
 * `key` names sharp's and libvips' releases with those settings, for the
 * cache (`ImageSizesCache`), so copies an older release made are made again.
 */
export function sharpImageResizer(sharp: SharpModule): { resize: ImageResizer; key: string } {
  return {
    resize: async (image, width) =>
      new Uint8Array(await sharp(image).rotate().resize({ width }).webp({ quality: 80 }).toBuffer()),
    key: `sharp ${sharp.versions.sharp ?? "unknown"} libvips ${sharp.versions.vips ?? "unknown"} webp quality 80 turned`,
  };
}

export interface ImageSizesResult {
  /** How many smaller copies were written. */
  written: number;
  /** How many of them came from the cache, made by an earlier build. */
  reused: number;
  /** The media library's images that couldn't be made smaller, whose copies are the image as it is. */
  failed: string[];
}

/**
 * Where a build keeps the smaller copies it made, for later builds, which
 * copy them from there rather than make them again: each copy by a hash of
 * the photo's bytes, its width, and `key`, which names what made it (the
 * resizer, its release, and its settings), so a changed photo, width, or
 * resizer makes a new one. A cache restored from elsewhere is trusted as
 * `node_modules` is: CI keeps it for the main branch's builds alone.
 */
export interface ImageSizesCache {
  /** The folder, kept between builds by the host or CI. */
  dir: string;
  /** What makes the copies, such as `sharp 0.35.5 libvips 8.18.7 webp q80`. */
  key: string;
}

/**
 * The folder a build keeps its cache in: a folder of the site's own in
 * `GOODFELLOW_CACHE_DIR`, relative to the site, where it's set, as the
 * starters' GitLab jobs set it to a folder their cache keeps, since `npm ci`
 * empties `node_modules` after GitLab has restored it; else `fallback`. Each
 * build takes out of its cache what it didn't use, so sites sharing a folder
 * would take out each other's: each gets one named by where it is, which a
 * checkout moved elsewhere finds empty once, and other builds of the same site
 * share, an older release's copies giving way to a newer's.
 */
export function buildCacheDir(root: string, fallback: string, env: NodeJS.ProcessEnv = process.env): string {
  const set = env[CACHE_DIR_VARIABLE]?.trim();
  if (!set) return fallback;
  const site = createHash("sha256").update(resolve(root)).digest("hex").slice(0, 16);
  return join(resolve(root, set), site);
}

/** A cached copy's file name. */
const CACHED_COPY = /^[0-9a-f]{64}\.webp$/;

/** A copy `keepCopy()` was writing, which a build stopped part way leaves behind. */
const PARTIAL_COPY = /^[0-9a-f]{64}\.webp\.\d+\.[0-9a-z]+\.partial$/;

function cachedCopy(cache: ImageSizesCache, source: string, width: number): string {
  const name = createHash("sha256").update(`${cache.key}\n${width}\n${source}`).digest("hex");
  return join(cache.dir, `${name}.webp`);
}

/** Keeps a copy in the cache, written whole before it's named, so a build that stops part way leaves no half copy. */
async function keepCopy(file: string, bytes: Uint8Array): Promise<void> {
  const partial = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.partial`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(partial, bytes);
    await rename(partial, file);
  } catch {
    // A cache that can't be written only means the next build makes the copy again.
    await rm(partial, { force: true }).catch(() => undefined);
  }
}

/**
 * Takes out of the cache the copies this build didn't use, so it holds only
 * the site's photos as they are, and copies a build stopped part way through
 * writing (a cancelled job, or one killed for its memory), leaving files made
 * since the build started, which another build may be using or writing, and
 * anything else.
 */
async function pruneCache(dir: string, used: Set<string>, started: number): Promise<void> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!CACHED_COPY.test(name) && !PARTIAL_COPY.test(name)) continue;
    const file = join(dir, name);
    if (used.has(file)) continue;
    const modified = await stat(file).then(
      (found) => found.mtimeMs,
      () => undefined,
    );
    if (modified !== undefined && modified < started) await rm(file, { force: true }).catch(() => undefined);
  }
}

/**
 * Writes the smaller copies of the media library's photos that pages list in
 * their `srcset` (see `imageSrcSet()`) into a built site, at each of `widths`
 * smaller than the photo, as WebP: `dist/media-sizes/800/photo.jpg.webp`. A
 * photo that can't be made smaller, or every one without a `resize`, is
 * copied as it is, so every address pages list is there (browsers read an
 * image by what it is, not its name). Copies already there are kept. With
 * a `cache`, copies an earlier build made of the same photo, at the same
 * width, with the same resizer, come from there, and the ones made are kept
 * there; copies of photos as they are, where one couldn't be made smaller,
 * never are, so a resizer that works next time makes them.
 */
export async function writeImageSizes(
  root: string,
  outDir: string,
  {
    resize,
    widths = IMAGE_WIDTHS,
    cache,
  }: { resize?: ImageResizer; widths?: readonly number[]; cache?: ImageSizesCache } = {},
): Promise<ImageSizesResult> {
  const started = Date.now();
  const sizes = await readMediaSizes(root);
  const failed: string[] = [];
  const used = new Set<string>();
  let written = 0;
  let reused = 0;
  const jobs = Object.entries(sizes).flatMap(([address, size]) =>
    imageWidths(address, size, widths).length > 0 ? [{ address, size }] : [],
  );
  // A few at a time, since each holds a photo in memory.
  const queue = [...jobs];
  async function work(): Promise<void> {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const source = join(root, "public", job.address.slice(1));
      // Only where there's a resizer, since copies of photos as they are are never cached. The photo is read once,
      // and its hash and copies made from those same bytes, never a hash kept in this process or read apart from the
      // copies, since a copy kept under another version's hash would show that version wherever it comes back;
      // reading a photo costs far less than making its copies.
      let image: Uint8Array | undefined = cache && resize ? await readFile(source).catch(() => undefined) : undefined;
      const hash = image && createHash("sha256").update(image).digest("hex");
      const targets = imageWidths(job.address, job.size, widths).map((width) => {
        const cached = cache && hash ? cachedCopy(cache, hash, width) : undefined;
        if (cached) used.add(cached);
        return { width, file: join(outDir, imageVariantPath(job.address, width).slice(1)), cached };
      });
      const missing = [];
      for (const target of targets) {
        if (!(await stat(target.file).catch(() => undefined))) missing.push(target);
      }
      if (missing.length === 0) continue;
      let resized = true;
      for (const target of missing) {
        await mkdir(dirname(target.file), { recursive: true });
        if (
          target.cached &&
          (await copyFile(target.cached, target.file).then(
            () => true,
            () => false,
          ))
        ) {
          written += 1;
          reused += 1;
          continue;
        }
        image ??= resize ? await readFile(source) : undefined;
        const bytes = image && resize ? await resize(image, target.width).catch(() => undefined) : undefined;
        if (bytes) {
          await writeFile(target.file, bytes);
          if (target.cached) await keepCopy(target.cached, bytes);
        } else {
          resized = false;
          await copyFile(source, target.file);
        }
        written += 1;
      }
      if (!resized) failed.push(job.address);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, work));
  if (cache) await pruneCache(cache.dir, used, started);
  return { written, reused, failed: failed.sort() };
}
