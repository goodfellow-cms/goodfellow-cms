import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  exportMarkdown,
  exportWordPress,
  formatMarkdownExport,
  formatMarkdownImport,
  formatWordPressExport,
  formatWordPressImport,
  importMarkdown,
  importWordPress,
  MarkdownExportError,
  MarkdownFolderError,
  withoutJpegDetails,
} from "./node-wordpress.js";
import { fakeWordPress, SAMPLE_IMAGE, SAMPLE_WORDPRESS_URL, sampleWordPressExport } from "./testing.js";
import { readWordPressExport } from "./wordpress.js";

let root: string;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function site() {
  root = await mkdtemp(join(tmpdir(), "goodfellow-wordpress-"));
  const write = async (path: string, text: string) => {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), text);
  };
  await write("content/site.json", JSON.stringify({ version: 1, title: "My site" }));
  await write("content/pages/index.json", JSON.stringify({ version: 1, data: { root: { props: { title: "Home" } } } }));
  await write("public/media/church.jpg", "an earlier photo");
  return write;
}

const fetcher = (wordpress = fakeWordPress()) => wordpress.fetch as unknown as typeof fetch;

/** A name from the site or a file read, with what would start a new line or a log command. */
const HOSTILE = "x\n::error::y\u2028##[group]z";

/** Checks each line of a report is one line, with none of HOSTILE's commands, and that it was printed `times` times. */
function expectOneLineEach(report: string, times: number) {
  for (const line of report.split("\n")) {
    expect(line).not.toMatch(/^::|##\[|[\r\u2028\u2029]/);
  }
  expect(report.split("x ::error::y ## [group]z").length - 1).toBe(times);
}

describe("the Markdown reports", () => {
  it("write each line of an import's report as one line, whatever the files' names hold", () => {
    const report = formatMarkdownImport({
      written: false,
      files: [],
      copied: [],
      skipped: [],
      plan: {
        summary: { pages: ["/a"], replaced: [HOSTILE], collections: [{ id: HOSTILE, path: HOSTILE, items: 1 }] },
        media: [],
        notes: [{ kind: "drafts", files: [HOSTILE] }],
      },
    } as unknown as Parameters<typeof formatMarkdownImport>[0]);
    expectOneLineEach(report, 4);
  });

  it("write each line of an export's report as one line, naming the folder as it is", () => {
    const report = formatMarkdownExport(
      {
        folder: "/site/out\tmd",
        export: {
          summary: { pages: 1, items: 0, menus: 0, media: 0 },
          notes: [{ kind: "left-out-block", name: HOSTILE, items: [HOSTILE] }],
        },
      } as unknown as Parameters<typeof formatMarkdownExport>[0],
      "/site",
    );
    expect(report.split("\n")[0]).toBe('Wrote "out\\tmd", a folder of Markdown files with:');
    expectOneLineEach(report, 2);
  });
});

describe("importing a WordPress site on disk", () => {
  it("writes its pages, posts and the media they use, with names of their own", async () => {
    const write = await site();
    await write("wordpress.xml", sampleWordPressExport());
    const result = await importWordPress(root, join(root, "wordpress.xml"), { fetch: fetcher() });
    expect(result.written).toBe(true);
    expect(result.copied).toHaveLength(3);

    const home = await readFile(join(root, "content/pages/index.json"), "utf8");
    // The site already had a church.jpg, so the copy is church-2.jpg.
    expect(home).toContain('"src": "/media/church-2.jpg"');
    expect(await readFile(join(root, "public/media/church.jpg"), "utf8")).toBe("an earlier photo");
    expect(new Uint8Array(await readFile(join(root, "public/media/church-2.jpg")))).toEqual(SAMPLE_IMAGE);
    expect(await readFile(join(root, "content/collections/posts/parish-picnic.md"), "utf8")).toContain(
      "image: /media/picnic.jpg",
    );

    const report = formatWordPressImport(result);
    expect(report).toContain("Imported from WordPress:");
    expect(report).toContain("- 4 pages, replacing /");
    expect(report).toContain('- 3 posts in the "posts" collection, at /news/{slug}, listed on /news');
    expect(report).toContain("The [contact-form-7] shortcode only works in WordPress, so it was left out: About us.");
  });

  it("writes each line of its report as one line, whatever the site's names hold", () => {
    const report = formatWordPressImport({
      written: false,
      copied: [],
      skipped: [],
      plan: {
        summary: {
          pages: ["/a"],
          replaced: [HOSTILE],
          menus: [HOSTILE],
          syncedBlocks: [HOSTILE],
          collection: { id: HOSTILE, path: HOSTILE },
          posts: 1,
        },
        media: [],
        notes: [{ kind: "converted", note: "shortcode", name: "b\r::warning::y ##[group]z", items: ["About"] }],
      },
    } as unknown as Parameters<typeof formatWordPressImport>[0]);
    expectOneLineEach(report, 5);
    expect(report).toContain("The [b ::warning::y ## [group]z] shortcode");
  });

  it("names the file written as it is, quoted where it can't be shown on one line", () => {
    const exported = (file: string) =>
      formatWordPressExport(
        {
          file,
          export: {
            summary: { pages: 1, posts: 0, categories: 0, tags: 0, menus: 0, media: 0 },
            notes: [{ kind: "left-out-block", name: HOSTILE, items: [HOSTILE] }],
          },
        } as unknown as Parameters<typeof formatWordPressExport>[0],
        "/site",
      );
    expect(exported("/site/out site.xml").split("\n")[0]).toBe("Wrote out site.xml, a WordPress export file with:");
    const report = exported("/site/out\tsite\n##[x].xml");
    expect(report.split("\n")[0]).toBe('Wrote "out\\tsite\\n\\u0023\\u0023[x].xml", a WordPress export file with:');
    expectOneLineEach(report, 2);
  });
  it("reads a site from its address, and leaves media it can't download where it is", async () => {
    await site();
    const wordpress = fakeWordPress();
    const failing = (async (url: string) =>
      url.includes("/uploads/") && url.includes("choir")
        ? { ok: false, status: 404 }
        : wordpress.fetch(url)) as unknown as typeof fetch;
    const result = await importWordPress(root, "stbrendan.example.org", { fetch: failing });
    expect(result.skipped).toEqual([
      { url: `${SAMPLE_WORDPRESS_URL}/wp-content/uploads/2026/05/choir.jpg`, reason: "download" },
    ]);
    const about = await readFile(join(root, "content/pages/about.json"), "utf8");
    expect(about).toContain(`"src": "${SAMPLE_WORDPRESS_URL}/wp-content/uploads/2026/05/choir.jpg"`);
    expect(formatWordPressImport(result)).toContain("1 media file couldn't be copied");
  });

  it("downloads media only from public https:// addresses, or the host it read the site from, and none too large", async () => {
    const write = await site();
    // An export file naming a private network's address, which nobody chose to read from.
    await write("wordpress.xml", sampleWordPressExport().replaceAll(SAMPLE_WORDPRESS_URL, "http://10.0.0.5"));
    const asked: string[] = [];
    const wordpress = fakeWordPress();
    const counting = (async (url: string) => {
      asked.push(url);
      return wordpress.fetch(url);
    }) as unknown as typeof fetch;
    const fromFile = await importWordPress(root, join(root, "wordpress.xml"), { fetch: counting, dryRun: false });
    expect(fromFile.copied).toEqual([]);
    expect(fromFile.skipped.length).toBeGreaterThan(0);
    expect(fromFile.skipped.every((file) => file.reason === "download")).toBe(true);
    expect(asked.filter((url) => url.startsWith("http://10.0.0.5"))).toEqual([]);

    // Read from its address on the person's network, written without https://, its own media comes across.
    await site();
    const atHome = (async (url: string) => {
      const answer = wordpress.handle(url.replace("https://10.0.0.5", SAMPLE_WORDPRESS_URL));
      const body =
        typeof answer.body === "string"
          ? answer.body.replaceAll(SAMPLE_WORDPRESS_URL, "https://10.0.0.5")
          : answer.body;
      return {
        ok: answer.status >= 200 && answer.status < 300,
        status: answer.status,
        headers: { get: (name: string) => answer.headers[name.toLowerCase()] ?? null },
        json: async () => JSON.parse(body as string) as unknown,
        body: new Response(typeof body === "string" ? body : body.slice()).body,
      };
    }) as unknown as typeof fetch;
    const fromHome = await importWordPress(root, "10.0.0.5", { fetch: atHome });
    expect(fromHome.copied.length).toBeGreaterThan(0);
    expect(fromHome.skipped).toEqual([]);

    // Too large, however it says so: read no further than the upload limit.
    await site();
    const huge = (async (url: string) => {
      const answer = await wordpress.fetch(url);
      return url.includes("/uploads/")
        ? { ...answer, headers: { get: () => null }, body: new Response(new Uint8Array(26 * 1024 * 1024)).body }
        : answer;
    }) as unknown as typeof fetch;
    const tooLarge = await importWordPress(root, "stbrendan.example.org", { fetch: huge });
    expect(tooLarge.copied).toEqual([]);
    expect(tooLarge.skipped.every((file) => file.reason === "size")).toBe(true);
  });

  it("only plans the import for a dry run", async () => {
    await site();
    const result = await importWordPress(root, SAMPLE_WORDPRESS_URL, { fetch: fetcher(), dryRun: true });
    expect(result.written).toBe(false);
    expect(formatWordPressImport(result)).toContain("Importing from WordPress would bring across:");
    await expect(readFile(join(root, "content/pages/about.json"), "utf8")).rejects.toThrow();
  });
});

describe("exporting a site on disk to WordPress", () => {
  it("writes an export file with the site's pages, posts, and media", async () => {
    const write = await site();
    await write("wordpress.xml", sampleWordPressExport());
    await importWordPress(root, join(root, "wordpress.xml"), { fetch: fetcher() });
    await write(
      "content/site.json",
      JSON.stringify({ version: 1, title: "St. Brendan's", url: "https://new.example.org" }),
    );

    const result = await exportWordPress(root, join(root, "out.xml"));
    expect(result.file).toBe(join(root, "out.xml"));
    const exported = readWordPressExport(await readFile(result.file, "utf8"));
    expect(exported.title).toBe("St. Brendan's");
    expect(exported.items.filter((item) => item.type === "post")).toHaveLength(3);
    expect(exported.media.map((file) => file.url)).toContain("https://new.example.org/media/church-2.jpg");

    const report = formatWordPressExport(result, root);
    expect(report).toContain("Wrote out.xml, a WordPress export file with:");
    expect(report).toContain("- 4 pages");
    expect(report).toContain("- 3 posts, with");
    expect(report).toContain("Tools → Import → WordPress");
  });
});

describe("exportMarkdown", () => {
  it("writes the site as a folder of Markdown files, with its media, never over files already there", async () => {
    await site();
    const result = await exportMarkdown(root, join(root, "out"));
    expect(result.folder).toBe(join(root, "out"));
    expect(await readFile(join(root, "out", "index.md"), "utf8")).toBe("---\ntitle: Home\npermalink: /\n---\n");
    expect(await readFile(join(root, "out", "media", "church.jpg"), "utf8")).toBe("an earlier photo");
    const report = formatMarkdownExport(result, root);
    expect(report).toContain("Wrote out, a folder of Markdown files with:");
    expect(report).toContain("- 1 page");
    expect(report).toContain("- 1 media file, in media/");

    await expect(exportMarkdown(root, join(root, "out"))).rejects.toThrow(MarkdownExportError);
  });
});

describe("photos' hidden details", () => {
  const segment = (marker: number, body: number[]) => [0xff, marker, 0, body.length + 2, ...body];
  const exif = (orientation: number) => [
    ..."Exif".split("").map((character) => character.charCodeAt(0)),
    0,
    0,
    // Little-endian TIFF, its first directory at 8, with one entry: Orientation.
    0x49,
    0x49,
    42,
    0,
    8,
    0,
    0,
    0,
    1,
    0,
    0x12,
    0x01,
    3,
    0,
    1,
    0,
    0,
    0,
    orientation,
    0,
    0,
    0,
  ];
  const jpeg = (app1: number[]) =>
    new Uint8Array([
      0xff,
      0xd8,
      ...segment(0xe0, [1, 2]),
      ...segment(0xe1, app1),
      ...segment(0xda, [9]),
      7,
      7,
      0xff,
      0xd9,
    ]);

  it("drops a JPEG's Exif details", () => {
    expect([...withoutJpegDetails(jpeg(exif(1)))]).toEqual([
      0xff,
      0xd8,
      ...segment(0xe0, [1, 2]),
      ...segment(0xda, [9]),
      7,
      7,
      0xff,
      0xd9,
    ]);
  });

  it("keeps them where they turn the photo", () => {
    const turned = jpeg(exif(6));
    expect(withoutJpegDetails(turned)).toBe(turned);
  });
});

describe("importing a folder of Markdown files on disk", () => {
  it("writes its pages and collections, copying the pictures they use but not SVGs", async () => {
    const write = await site();
    await write("old/about.md", "---\ntitle: About us\n---\n\n![Church](img/church.jpg) ![Logo](img/logo.svg)\n");
    await write("old/posts/hello.md", "---\ntitle: Hello\ndate: 2026-01-02\n---\n\nHi.\n");
    await write("old/img/church.jpg", "a photo");
    await write("old/img/logo.svg", "<svg/>");
    await write("old/node_modules/x/readme.md", "# Not content");
    await write("old/.github/notes.md", "# Not content either");

    const dry = await importMarkdown(root, join(root, "old"), { dryRun: true });
    expect(dry.written).toBe(false);
    expect(dry.files).toEqual(["about.md", "img/church.jpg", "img/logo.svg", "posts/hello.md"]);
    expect(formatMarkdownImport(dry)).toContain("Importing the Markdown files would bring across:");

    const result = await importMarkdown(root, join(root, "old"));
    expect(result.written).toBe(true);
    expect(result.copied).toEqual(["img/church.jpg"]);
    expect(result.skipped).toEqual([{ file: "img/logo.svg", reason: "type" }]);
    // The photo the site had keeps its name; the new one gets one of its own.
    const about = await readFile(join(root, "content/pages/about.json"), "utf8");
    expect(about).toContain("/media/church-2.jpg");
    expect(about).not.toContain("logo.svg");
    expect(await readFile(join(root, "public/media/church-2.jpg"), "utf8")).toBe("a photo");
    expect(await readFile(join(root, "content/collections/posts/hello.md"), "utf8")).toContain("date: 2026-01-02");
    const words = formatMarkdownImport(result);
    expect(words).toContain('- 1 item in the "posts" collection, at /posts/{slug}');
    expect(words).toContain("1 SVG image wasn't copied");
  });

  it("says so when there's no folder", async () => {
    await site();
    await expect(importMarkdown(root, join(root, "missing"))).rejects.toBeInstanceOf(MarkdownFolderError);
  });
});
