import { describe, expect, it } from "vitest";
import { type ContentSource, loadSiteContent } from "../content/load.js";
import { parseBlocks } from "./blocks.js";
import { type ConversionNote, itemParts, MAX_SYNCED_PLACED, type Part } from "./convert.js";
import { planWordPressImport } from "./import.js";
import type { WordPressMenuItem, WordPressSite } from "./model.js";
import { fetchWordPressSite, type WordPressFetch } from "./rest.js";

/** How long `run` takes, in milliseconds. */
function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function source(files: Record<string, string>): ContentSource {
  return {
    read: async (path) => files[path],
    list: async (dir) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)),
  };
}

describe("reading WordPress's blocks", () => {
  it("takes time in step with the content's length, however its comments are arranged", () => {
    // Many block comments ending at the one `-->`, after a long run of spaces.
    const shared = `${"<!-- wp:a ".repeat(20_000)}${" ".repeat(200_000)}-->`;
    expect(timed(() => parseBlocks(shared))).toBeLessThan(1_000);
    // Blocks opened deep, then closers for a block that isn't open.
    const closers = `${"<!-- wp:group -->".repeat(20_000)}${"<!-- /wp:other -->".repeat(20_000)}`;
    expect(timed(() => parseBlocks(closers))).toBeLessThan(1_000);
  });

  it("still closes back to the block a closer names, as before", () => {
    const [group] = parseBlocks(
      "<!-- wp:group --><!-- wp:column --><p>a</p><!-- /wp:other --><!-- /wp:group --><!-- wp:spacer   /-->",
    );
    expect(group?.innerBlocks.map((block) => block.name)).toEqual(["core/column"]);
    expect(parseBlocks("<!-- wp:spacer   /-->")[0]).toMatchObject({ name: "core/spacer", attrs: {} });
    expect(parseBlocks('<!-- wp:spacer {"height":"4px"}   /-->')[0]?.attrs).toEqual({ height: "4px" });
    expect(parseBlocks('<!-- wp:spacer {"height":"4px"}/-->')[0]?.name).toBe("core/freeform");
  });
});

describe("synced patterns placed inside each other", () => {
  it("are brought across no more than a page could use, and the rest left out with a note", () => {
    // Each pattern places the next twice, which would place the last one 4,096 times over.
    const reusable: Record<number, string> = {};
    for (let ref = 1; ref <= 12; ref++) {
      reusable[ref] = `<!-- wp:block {"ref":${ref + 1}} /--><!-- wp:block {"ref":${ref + 1}} /-->`;
    }
    reusable[13] = "<!-- wp:paragraph --><p>Hello</p><!-- /wp:paragraph -->";
    const notes: [ConversionNote, string][] = [];
    const parts = itemParts(
      { content: '<!-- wp:block {"ref":1} /-->', rendered: false },
      {
        link: (address) => address,
        media: (address) => address,
        attachment: () => undefined,
        reusable: (id) => reusable[id],
        note: (note, name) => notes.push([note, name]),
      },
    );
    const placed = (list: Part[]): number =>
      list.reduce((count, part) => count + (part.kind === "synced" ? 1 + placed(part.parts) : 0), 0);
    expect(placed(parts)).toBe(MAX_SYNCED_PLACED);
    expect(notes).toEqual([["dropped", "core/block"]]);
  });
});

describe("a menu's items", () => {
  it("are put under their top-level item once each, however long a chain of parents is", async () => {
    const items: WordPressMenuItem[] = [{ id: 1, parent: 0, order: 0, label: "Top", url: "https://old.example/" }];
    for (let id = 2; id <= 3_000; id++) {
      items.push({ id, parent: id - 1, order: id, label: `Item ${id}`, url: `https://old.example/${id}` });
    }
    const site: WordPressSite = {
      title: "Old",
      description: "",
      url: "https://old.example",
      items: [],
      categories: [],
      tags: [],
      menus: [{ name: "Main", slug: "main", items }],
      media: [],
      reusableBlocks: {},
      other: {},
      source: "export-file",
    };
    const content = await loadSiteContent(
      source({ "content/site.json": JSON.stringify({ version: 1, title: "New", url: "https://new.example/" }) }),
    );
    const started = performance.now();
    const plan = planWordPressImport(site, content);
    expect(performance.now() - started).toBeLessThan(2_000);
    const menus = plan.changes.find((change) => change.path === "content/menus.json");
    const main = JSON.parse(menus && "content" in menus ? String(menus.content) : "{}").menus.main;
    expect(main).toHaveLength(1);
    expect(main[0].children).toHaveLength(2_999);
  });
});

describe("reading a WordPress site's answers", () => {
  const index = { name: "Old", description: "", url: "https://old.example", namespaces: ["wp/v2"] };
  /** A site whose list of pages answers with `pages`, everything else with an empty list. */
  const site =
    (pages: (url: string) => Awaited<ReturnType<WordPressFetch>>): WordPressFetch =>
    async (url) => {
      if (url.includes("/wp/v2/pages")) return pages(url);
      const data = url.endsWith("/wp-json/") || url.endsWith("/wp-json") ? index : [];
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => data };
    };

  it("gives up on one longer than an import reads at once, whether or not it says how long it is", async () => {
    let cancelled = 0;
    const said = site(() => ({
      ok: true,
      status: 200,
      headers: { get: (name) => (name === "content-length" ? String(64 * 1024 * 1024) : null) },
      json: async () => [],
      body: {
        getReader: () => {
          throw new Error("Not read.");
        },
        cancel: async () => {
          cancelled++;
        },
      },
    }));
    await expect(fetchWordPressSite("https://old.example", { fetch: said })).rejects.toMatchObject({
      problem: "unreachable",
    });
    // The answer it doesn't read is let go of.
    expect(cancelled).toBe(1);
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const streamed = site(() => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => [],
      body: {
        getReader: () => ({
          read: async () => (sent++ < 64 ? { done: false, value: chunk } : { done: true }),
          cancel: async () => {},
        }),
      },
    }));
    await expect(fetchWordPressSite("https://old.example", { fetch: streamed })).rejects.toMatchObject({
      problem: "unreachable",
    });
    expect(sent).toBeLessThan(40);
  });

  it("fails when a later page can't be read, and stops only at the page past the last", async () => {
    const full = Array.from({ length: 100 }, (_, at) => ({
      id: at + 1,
      slug: `page-${at + 1}`,
      status: "publish",
      link: `https://old.example/page-${at + 1}/`,
      title: { rendered: `Page ${at + 1}` },
      content: { rendered: "<p>Text</p>" },
    }));
    const answer = (data: unknown) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => data });
    const tooLong = site((url) =>
      url.includes("page=1&")
        ? answer(full)
        : { ...answer([]), headers: { get: (name: string) => (name === "content-length" ? "999999999" : null) } },
    );
    await expect(fetchWordPressSite("https://old.example", { fetch: tooLong })).rejects.toMatchObject({
      problem: "unreachable",
    });
    const pastLast = site((url) =>
      url.includes("page=1&")
        ? answer(full)
        : { ok: false, status: 400, headers: { get: () => null }, json: async () => ({}) },
    );
    const read = await fetchWordPressSite("https://old.example", { fetch: pastLast });
    expect(read.items.filter((item) => item.type === "page")).toHaveLength(100);
  });

  it("reads one that arrives in pieces", async () => {
    const text = new TextEncoder().encode(JSON.stringify([]));
    let sent = false;
    const pieces = site(() => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => {
        throw new Error("Read as it arrives instead.");
      },
      body: {
        getReader: () => ({
          read: async () => {
            if (sent) return { done: true };
            sent = true;
            return { done: false, value: text };
          },
          cancel: async () => {},
        }),
      },
    }));
    await expect(fetchWordPressSite("https://old.example", { fetch: pieces })).resolves.toMatchObject({ items: [] });
  });
});
