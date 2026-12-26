import {
  type Collection,
  collectionFileSchema,
  type Page,
  type SiteContent,
  siteSettingsSchema,
} from "@goodfellow-cms/core";
import { mediaField, SiteImage } from "@goodfellow-cms/react";
import { createPageRenderer } from "@goodfellow-cms/react/server";
import type { ComponentConfig } from "@puckeditor/core";
import { describe, expect, it } from "vitest";
import { blocks, categories } from "./index.js";

const renderPage = createPageRenderer({ blocks, categories });

const content: SiteContent = {
  settings: siteSettingsSchema.parse({ version: 1, title: "St. Joseph", url: "https://parish.example.org" }),
  menus: {},
  header: { version: 1, data: { root: { props: {} }, content: [] } },
  footer: { version: 1, data: { root: { props: {} }, content: [] } },
  pages: [],
  collections: [],
  customCss: "",
};

let ids = 0;
const block = (type: string, props: object) => {
  ids += 1;
  return { type, props: { id: `b${ids}`, className: "", ...props } };
};
const image = (src: string) => block("Image", { src, alt: "" });
const text = (length: number) => block("Text", { content: `<p>${"a".repeat(length)}</p>`, align: "left" });

/** The pictures a page loads first, and the ones it leaves until they're near the screen. */
async function loading(blocksData: unknown[], options = {}) {
  const data = { root: { props: {} }, content: blocksData };
  const page = { path: "/", file: "", content: { version: 1, data } } as unknown as Page;
  const html = await renderPage(content, page, {}, options);
  const images = html.match(/<img [^>]*>/g) ?? [];
  const src = (tag: string) => /src="\/media\/([^"]*)"/.exec(tag)?.[1];
  return {
    first: images.filter((tag) => tag.includes('fetchPriority="high"') && !tag.includes('loading="lazy"')).map(src),
    later: images.filter((tag) => tag.includes('loading="lazy"')).map(src),
  };
}

describe("the picture at the top of a page", () => {
  it("is loaded first, and the others as they come near the screen", async () => {
    const heading = block("Heading", { text: "Welcome", level: "h1", align: "left" });
    expect(await loading([heading, image("/media/church.jpg"), image("/media/hall.jpg")])).toEqual({
      first: ["church.jpg"],
      later: ["hall.jpg"],
    });
  });

  it("is a Section's background before what's in it, and what's in it before what's after", async () => {
    const section = (backgroundImage: string) =>
      block("Section", { backgroundImage, content: [image("/media/inside.jpg")] });
    expect((await loading([section("/media/behind.jpg"), image("/media/after.jpg")])).first).toEqual(["behind.jpg"]);
    expect((await loading([section(""), image("/media/after.jpg")])).first).toEqual(["inside.jpg"]);
  });

  it("isn't a Section's background that no picture is drawn for", async () => {
    const section = (props: object) => block("Section", { content: [image("/media/inside.jpg")], ...props });
    const fixed = section({ backgroundImage: "/media/behind.jpg", className: "bg-fixed" });
    expect((await loading([fixed])).first).toEqual(["inside.jpg"]);
    const unsafe = section({ backgroundImage: "/media/be\u0001hind.jpg" });
    expect((await loading([unsafe])).first).toEqual(["inside.jpg"]);
    // Nor is one too small to wait for.
    const media = { "/media/dots.png": { width: 16, height: 16 } };
    const small = section({ backgroundImage: "/media/dots.png" });
    expect((await loading([small], { media })).first).toEqual(["inside.jpg"]);
  });

  it("is Media and text's picture, but not one a File only links to", async () => {
    const media = block("MediaText", { media: "/media/church.jpg", alt: "The church's front doors", content: [] });
    const file = block("File", { file: "/media/map.jpg", label: "Map", button: true, buttonLabel: "Download" });
    expect((await loading([file, media, image("/media/hall.jpg")])).first).toEqual(["church.jpg"]);
    // Its address and description aren't words that come before it.
    expect((await loading([text(590), media])).first).toEqual(["church.jpg"]);
    const video = block("MediaText", { media: "/media/tour.mp4", alt: "", content: [] });
    expect((await loading([video, image("/media/hall.jpg")])).first).toEqual(["hall.jpg"]);
  });

  it("isn't one that a screenful of words or many blocks come before", async () => {
    expect((await loading([text(100), image("/media/church.jpg")])).first).toEqual(["church.jpg"]);
    expect(await loading([text(1000), image("/media/church.jpg")])).toEqual({ first: [], later: ["church.jpg"] });
    const spaces = Array.from({ length: 20 }, () => block("Space", { size: "md" }));
    expect((await loading([...spaces, image("/media/church.jpg")])).first).toEqual([]);
  });

  it("isn't one after an item's long text, and is the first picture in a list of items", async () => {
    const entry = (slug: string, fields: Record<string, unknown>) => ({
      collection: "news",
      slug,
      file: `content/collections/news/${slug}.json`,
      path: `/news/${slug}`,
      content: { version: 1 as const, fields },
    });
    const news = (length: number, markdown: boolean): Collection => ({
      id: "news",
      file: "content/collections/news/_collection.json",
      settings: collectionFileSchema.parse({
        version: 1,
        name: "News",
        entryName: "Story",
        path: "/news/{slug}",
        ...(markdown && { markdown: { body: "body" } }),
        fields: [
          { name: "title", label: "Title", type: "text" },
          { name: "body", label: "Body", type: markdown ? "richtext" : "textarea" },
          { name: "photo", label: "Photo", type: "image" },
        ],
      }),
      entries: [
        entry("a", { title: "A", body: `1 < 2 ${"a".repeat(length)}` }),
        entry("b", { title: "B", photo: "/media/b.jpg" }),
        entry("c", { title: "C", photo: "/media/c.jpg" }),
      ],
    });
    const first = async (blocksData: unknown[], collection: Collection, slug?: string) => {
      const data = { root: { props: {} }, content: blocksData };
      const page = {
        path: "/",
        file: "",
        content: { version: 1, data },
        ...(slug && { entry: { collection: "news", slug } }),
      };
      const html = await renderPage({ ...content, collections: [collection] }, page as unknown as Page);
      return (html.match(/<img [^>]*fetchPriority="high"[^>]*>/g) ?? []).map((tag) => /src="([^"]*)"/.exec(tag)?.[1]);
    };
    const body = block("EntryField", { field: "body", style: "text", copyLabel: "" });
    for (const markdown of [false, true]) {
      expect(await first([body, image("/media/after.jpg")], news(100, markdown), "a")).toEqual(["/media/after.jpg"]);
      expect(await first([body, image("/media/after.jpg")], news(1000, markdown), "a")).toEqual([]);
    }
    const list = block("CollectionList", {
      ...blocks.CollectionList.defaultProps,
      collection: "news",
      layout: "cards",
      imageField: "photo",
    });
    expect(await first([list, image("/media/after.jpg")], news(10, false))).toEqual(["/media/b.jpg"]);
  });

  it("isn't one after a long text in its own block", async () => {
    const Story: ComponentConfig = {
      fields: { words: { type: "textarea" }, picture: mediaField("Picture") },
      render: ({ words, picture }) => (
        <div>
          <p>{words}</p>
          <SiteImage src={picture} alt="" loading="lazy" />
        </div>
      ),
    };
    const render = createPageRenderer({ blocks: { ...blocks, Story }, categories });
    const priority = async (length: number) => {
      const story = block("Story", { words: "a".repeat(length), picture: "/media/church.jpg" });
      const data = { root: { props: {} }, content: [story] };
      return /fetchPriority="high"/.test(
        await render(content, { path: "/", file: "", content: { version: 1, data } } as unknown as Page),
      );
    };
    expect(await priority(100)).toBe(true);
    expect(await priority(1000)).toBe(false);
  });

  it("can be one from another site, whatever its address ends with", async () => {
    for (const address of ["https://cdn.example.org/hero.jpg?v=1", "https://cdn.example.org/hero"]) {
      const data = { root: { props: {} }, content: [image(address), image("/media/church.jpg")] };
      const html = await renderPage(content, { path: "/", file: "", content: { version: 1, data } } as unknown as Page);
      expect(/<img [^>]*fetchPriority="high"[^>]*>/.exec(html)?.[0]).toContain(`src="${address}"`);
    }
  });

  it("leaves the rest to download as wide as their columns, where the build makes copies of them", async () => {
    const photo = { width: 2000, height: 1500 };
    const sizes = async (one: unknown) => {
      const data = { root: { props: {} }, content: [image("/media/first.jpg"), one] };
      const page = { path: "/", file: "", content: { version: 1, data } } as unknown as Page;
      const media = { "/media/a.jpg": photo };
      const html = await renderPage(content, page, {}, { media, imageWidths: [480, 800] });
      return /<img [^>]*src="\/media\/a.jpg"[^>]*>/.exec(html)?.[0].match(/ sizes="([^"]*)"/)?.[1];
    };
    const picture = { src: "/media/a.jpg", alt: "", caption: "" };
    const text = { media: "/media/a.jpg", alt: "", content: [] };
    expect(await sizes(image("/media/a.jpg"))).toBe("auto, 100vw");
    expect(await sizes(block("Gallery", { images: [picture], columns: "4" }))).toBe(
      "auto, (min-width: 48rem) 25vw, 50vw",
    );
    expect(await sizes(block("MediaText", { ...text, width: "third" }))).toBe("auto, (min-width: 48rem) 33vw, 100vw");
    // It's cut to fill the Section, so where that's tall, it's as wide as its shape makes it.
    const section = (props: object) =>
      sizes(block("Section", { backgroundImage: "/media/a.jpg", content: [], ...props }));
    expect(await section({ minHeight: "screen" })).toBe("max(100vw, 1.33 * 100vh)");
    expect(await section({})).toBe("max(100vw, 1.33 * 24rem)");
  });

  it("isn't an icon beside the words, where its size is known", async () => {
    const media = { "/media/icon.png": { width: 64, height: 64 }, "/media/church.jpg": { width: 2000, height: 900 } };
    expect((await loading([image("/media/icon.png"), image("/media/church.jpg")], { media })).first).toEqual([
      "church.jpg",
    ]);
  });
});
