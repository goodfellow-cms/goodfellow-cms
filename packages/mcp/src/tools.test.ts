import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { blocks } from "@goodfellow-cms/blocks";
import { type FileChange, type StorageLike, serializeContent } from "@goodfellow-cms/core";
import { github } from "@goodfellow-cms/github";
import { fakeGitHub } from "@goodfellow-cms/github/testing";
import { describeSite, templateOnly } from "@goodfellow-cms/react";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createGoodfellowServer, type Screenshotter } from "./index.js";
import { LOCAL_DRAFT_FILE, localBackend, parseLocalSite, servedAt } from "./local.js";

const starter = resolve(import.meta.dirname, "../../../templates/starter");

/** The starter's content, at the address https://parish.example. */
function starterFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(join(starter, "content"), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name)
      .slice(starter.length + 1)
      .split("\\")
      .join("/");
    files[path] = readFileSync(join(starter, path), "utf8");
  }
  const site = JSON.parse(files["content/site.json"] ?? "{}");
  files["content/site.json"] = `${JSON.stringify({ ...site, url: "https://parish.example" }, null, 2)}\n`;
  files["public/media/photo.jpg"] = "not really a photo";
  return files;
}

function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

async function connect(
  options: { description?: unknown; screenshots?: Screenshotter; files?: Record<string, string>; pages?: boolean } = {},
) {
  const fake = fakeGitHub({ repo: "parish/site", files: options.files ?? starterFiles(), pages: options.pages });
  const host = github({
    repo: "parish/site",
    signIn: false,
    fetch: fake.fetch,
    storage: { local: memoryStorage(), session: memoryStorage() },
  });
  const description = options.description ?? describeSite({ blocks });
  const server = createGoodfellowServer({
    sites: async () => [{ id: "github:parish/site", label: "St. Joseph" }],
    backend: async () => host.signInWithToken("test-token", false),
    fetch: async (input) =>
      ["https://parish.example/goodfellow-site.json", "https://parish.github.io/site/goodfellow-site.json"].includes(
        String(input),
      )
        ? Response.json(description)
        : new Response("Not found", { status: 404 }),
    ...(options.screenshots && { screenshots: options.screenshots }),
    now: () => new Date("2026-10-14T12:00:00Z"),
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientTransport);
  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
    };
    const [first] = result.content;
    return {
      isError: result.isError === true,
      text: first?.text ?? "",
      json: () => JSON.parse(first?.text ?? "null"),
      content: result.content,
    };
  }
  return { fake, client, call };
}

const heading = (text: string) => ({
  type: "Heading",
  id: "b1",
  parent: null,
  slot: null,
  props: { text, level: "h1", align: "left" },
});

describe("reading a site", () => {
  it("tells Claude how to work with Goodfellow sites", async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toContain("draft");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["get_site", "save_page", "publish", "submit_for_review"]),
    );
    // No screenshots where the server can't take them.
    expect(tools.map((tool) => tool.name)).not.toContain("screenshot");
    // Clients ask before what can't be undone from a draft.
    const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations?.destructiveHint]));
    expect(hints).toMatchObject({
      delete_page: true,
      delete_item: true,
      publish: true,
      discard_draft: true,
      save_page: false,
      get_site: false,
    });
  });

  it("gives an overview of the site, then a page's blocks", async () => {
    const { call } = await connect();
    const site = (await call("get_site")).json();
    expect(site).toMatchObject({ site: "github:parish/site", address: "https://parish.example" });
    expect(site.pages).toEqual(["/", "/404", "/about", "/news"]);
    expect(site.collections).toEqual([{ id: "news", entries: 2 }]);
    expect(site.blocks).toEqual(expect.arrayContaining([{ name: "Heading", label: "Heading" }]));

    const about = (await call("get_page", { address: "about" })).json();
    expect(about.address).toBe("/about");
    expect(about.blocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "Heading", props: expect.objectContaining({ text: "About us" }) }),
      ]),
    );
    expect((await call("get_page", { address: "/nowhere" })).text).toContain("no page at /nowhere");
  });

  it("describes the site's blocks and their props", async () => {
    const { call } = await connect();
    const { blocks: described } = (await call("get_blocks", { names: ["Section"] })).json();
    expect(described).toEqual([
      expect.objectContaining({
        name: "Section",
        slots: ["content"],
        props: expect.objectContaining({ type: "object" }),
      }),
    ]);
  });

  it("reads collections and their items", async () => {
    const { call } = await connect();
    const news = (await call("get_collection", { collection: "news" })).json();
    expect(news).toMatchObject({ name: "News", address: "/news/{slug}" });
    expect(news.items).toEqual(expect.arrayContaining([{ slug: "welcome", address: "/news/welcome" }]));
    const item = (await call("get_item", { collection: "news", slug: "welcome" })).json();
    expect(item.values.title).toBe("Welcome to our new website");
    expect((await call("list_media")).json()).toContainEqual({ address: "/media/photo.jpg", bytes: 18 });
  });

  it("lists media with the credits pages show for them", async () => {
    const files = starterFiles();
    files["public/media/choir.jpg"] = "a photo of a choir";
    files["content/media.json"] = `${JSON.stringify({
      version: 1,
      credits: { "/media/choir.jpg": { title: "Choir", creator: "A. Singer", license: "CC BY 2.0" } },
    })}\n`;
    const { call } = await connect({ files });
    expect((await call("list_media")).json()).toEqual([
      {
        address: "/media/choir.jpg",
        bytes: 18,
        credit: { title: "Choir", creator: "A. Singer", source: "", license: "CC BY 2.0" },
      },
      { address: "/media/photo.jpg", bytes: 18 },
    ]);
  });

  it("explains when the site's description can't be read", async () => {
    const { call } = await connect({ description: "<!doctype html>" });
    const result = await call("get_site");
    expect(result.isError).toBe(true);
    expect(result.text).toContain("couldn't read what blocks the site has");
  });
});

describe("changing a site", () => {
  it("keeps changes in a draft until they're published, in one go", async () => {
    const { call, fake } = await connect();
    const saved = (await call("save_page", { address: "/about", blocks: [heading("About St. Joseph")] })).json();
    expect(saved).toMatchObject({ draft: expect.stringMatching(/^20261014-[a-z0-9]{6}$/), saved: "changed" });
    const { draft } = saved;

    // The live site is as it was; the draft has the change.
    expect((await call("get_page", { address: "/about" })).text).toContain("About us");
    expect((await call("get_page", { address: "/about", draft })).json().blocks).toEqual([
      expect.objectContaining({ type: "Heading", props: expect.objectContaining({ text: "About St. Joseph" }) }),
    ]);

    // More changes go in the same draft.
    await call("save_page", {
      address: "/summer-fair",
      draft,
      settings: { title: "Summer fair" },
      blocks: [heading("Summer fair")],
    });
    await call("save_item", {
      collection: "news",
      slug: "fair",
      draft,
      values: { title: "Fair news", date: "2026-07-01" },
    });
    expect((await call("get_draft", { draft })).json().changes).toEqual([
      { file: "content/collections/news/fair.json", changed: true },
      { page: "/about", changed: true },
      { page: "/summer-fair", changed: true },
    ]);

    const head = fake.repo.head();
    expect((await call("publish", { draft, message: "New summer fair page" })).json()).toMatchObject({
      published: true,
    });
    expect(fake.repo.commitAt(fake.repo.head())?.parent).toBe(head);
    expect(fake.repo.commitAt(fake.repo.head())?.message).toBe("New summer fair page");
    expect(fake.repo.files().get("content/pages/summer-fair.json")).toContain('"title": "Summer fair"');
    expect(fake.repo.files().get("content/collections/news/fair.json")).toContain('"title": "Fair news"');
    expect([...fake.repo.branches.keys()]).toEqual(["main"]);
    expect((await call("get_draft", { draft })).text).toContain("isn't there any more");
  });

  it("lists the drafts there are, and moves a page with every link to it, sending its old address on", async () => {
    // The About page shows the starter's placeholder picture.
    const { call, fake } = await connect({
      files: { ...starterFiles(), "public/media/placeholder.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" },
    });
    expect((await call("list_drafts")).json()).toEqual({ drafts: [] });
    const moved = (await call("move_page", { address: "/about", to: "/about-us" })).json();
    expect(moved).toMatchObject({ address: "/about-us", from: "/about", saved: "moved" });
    expect((await call("list_drafts")).json()).toEqual({ drafts: [{ draft: moved.draft }] });
    const files = fake.repo.files(`goodfellow-draft-${moved.draft}`);
    expect(files.has("content/pages/about.json")).toBe(false);
    expect(files.get("content/pages/about-us.json")).toContain("About us");
    expect(files.get("content/menus.json")).toContain('"/about-us"');
    expect(files.get("content/menus.json")).not.toContain('"/about"');
    expect(JSON.parse(String(files.get("content/redirects.json") ?? "{}")).redirects).toContainEqual({
      from: "/about",
      to: "/about-us",
    });
    // Nothing links to the old address, so publishing passes the checks.
    expect((await call("publish", { draft: moved.draft, message: "Move About" })).isError).toBe(false);

    expect((await call("move_page", { address: "/", to: "/home" })).text).toContain("home page can't move");
    expect((await call("move_page", { address: "/about-us", to: "/news/welcome" })).text).toContain("already taken");
  });

  it("schedules pages and items, and keeps a schedule it isn't given", async () => {
    const { call, fake } = await connect();
    const { draft } = (
      await call("save_page", { address: "/advent", blocks: [heading("Advent")], showFrom: "2026-11-29T09:00" })
    ).json();
    const file = () =>
      JSON.parse(String(fake.repo.files(`goodfellow-draft-${draft}`).get("content/pages/advent.json") ?? "{}"));
    expect(file().showFrom).toBe("2026-11-29T09:00");
    await call("save_page", { address: "/advent", draft, settings: { title: "Advent" } });
    expect(file().showFrom).toBe("2026-11-29T09:00");
    await call("save_page", { address: "/advent", draft, showFrom: "", hideAfter: "2026-12-25T00:00" });
    expect(file()).toMatchObject({ hideAfter: "2026-12-25T00:00" });
    expect(file()).not.toHaveProperty("showFrom");
    expect((await call("save_page", { address: "/advent", draft, showFrom: "2026-02-30T09:00" })).text).toContain(
      "must be a date and time that exists",
    );
    expect(
      (
        await call("save_page", {
          address: "/advent",
          draft,
          showFrom: "2026-12-26T00:00",
          hideAfter: "2026-12-25T00:00",
        })
      ).text,
    ).toContain("hideAfter must come after showFrom");

    await call("save_item", {
      collection: "news",
      slug: "fair",
      draft,
      values: { title: "Fair news", date: "2026-07-01" },
      hideAfter: "2026-08-01T00:00",
    });
    expect(fake.repo.files(`goodfellow-draft-${draft}`).get("content/collections/news/fair.json")).toContain(
      '"hideAfter": "2026-08-01T00:00"',
    );
  });

  it("saves only blocks the site has, and says what it left out", async () => {
    const { call, fake } = await connect();
    const saved = (
      await call("save_page", {
        address: "/about",
        blocks: [heading("Kept"), { type: "Carousel", id: "b2", parent: null, slot: null, props: {} }],
      })
    ).json();
    expect(saved.ignored).toContain("1 block(s) weren't saved");
    const file = fake.repo.files(`goodfellow-draft-${saved.draft}`).get("content/pages/about.json");
    expect(file).toContain('"text": "Kept"');
    expect(file).not.toContain("Carousel");
  });

  it("refuses addresses pages can't have", async () => {
    const { call } = await connect();
    expect((await call("save_page", { address: "/news/welcome", blocks: [] })).text).toContain(
      "already a collection item's address",
    );
    expect((await call("save_page", { address: "/admin", blocks: [] })).text).toContain("kept for the admin panel");
    expect((await call("save_page", { address: "/About Us!", blocks: [] })).text).toContain(
      "can't be a page's address",
    );
    expect((await call("delete_page", { address: "/" })).text).toContain("home page can't be deleted");
  });

  it("says which menus still link to a page it deletes, and won't publish the broken link", async () => {
    const { call } = await connect();
    const { draft } = (await call("save_menu", { menu: "main", items: [{ label: "About", href: "/about" }] })).json();
    const deleted = (await call("delete_page", { address: "/about", draft })).json();
    expect(deleted.note).toContain("The footer and main menus still link to /about");
    const refused = await call("publish", { draft, message: "Remove About" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("links to /about, which isn't a page or item on the site");
  });

  it("leaves a sourced collection's items to the system they come from", async () => {
    const files = starterFiles();
    // A file the site never reads, since the news collection's items come from its source, which links to /about.
    files["content/collections/news/welcome.json"] = (files["content/collections/news/welcome.json"] ?? "").replace(
      "<strong>Collections</strong>",
      '<a href="/about">Collections</a>',
    );
    files["public/media/placeholder.svg"] = "<svg xmlns='http://www.w3.org/2000/svg'/>";
    // One the site would refuse, which would stop every publish's checks if it were read.
    files["content/collections/news/broken.json"] = "not JSON";
    // A collection of the site's own, an item of which the news file names.
    const news = JSON.parse(files["content/collections/news/_collection.json"] ?? "{}");
    news.fields.push({ type: "item", label: "Author", name: "author", collection: "staff" });
    files["content/collections/news/_collection.json"] = `${JSON.stringify(news, null, 2)}\n`;
    files["content/collections/news/welcome.json"] = (files["content/collections/news/welcome.json"] ?? "").replace(
      '"date":',
      '"author": "ann",\n    "date":',
    );
    files["content/collections/staff/_collection.json"] = `${JSON.stringify(
      {
        version: 1,
        name: "Staff",
        entryName: "Person",
        path: "/news/{slug}",
        fields: [{ type: "text", label: "Name", name: "title" }],
      },
      null,
      2,
    )}\n`;
    files["content/collections/staff/ann.json"] = '{\n  "version": 1,\n  "fields": {\n    "title": "Ann"\n  }\n}\n';
    const { call, fake } = await connect({
      files,
      description: { ...describeSite({ blocks }), collections: { news: { source: "./lib/news.ts" } } },
    });
    expect((await call("get_site")).json().collections).toEqual([
      { id: "news", itemsFrom: expect.stringContaining("./lib/news.ts") },
      { id: "staff", entries: 1 },
    ]);
    const collection = (await call("get_collection", { collection: "news" })).json();
    expect(collection.items).toEqual([]);
    expect(collection.itemsFrom).toContain("./lib/news.ts");
    expect((await call("get_item", { collection: "news", slug: "welcome" })).text).toContain('no item "welcome"');
    for (const refused of [
      await call("save_item", { collection: "news", slug: "new", values: { title: "New", date: "2026-10-02" } }),
      await call("delete_item", { collection: "news", slug: "welcome" }),
    ]) {
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("come from another system (./lib/news.ts");
    }
    expect((await call("list_drafts")).json()).toEqual({ drafts: [] });

    // Moving a page leaves the files alone, and a link to a sourced item's page, which can't be checked here,
    // doesn't stop publishing, while one to a page the site doesn't have still does.
    const { draft } = (await call("move_page", { address: "/about", to: "/about-us" })).json();
    expect(fake.repo.files(`goodfellow-draft-${draft}`).get("content/collections/news/welcome.json")).toContain(
      'href="/about"',
    );
    await call("save_menu", { menu: "main", items: [{ label: "Open day", href: "/news/open-day" }], draft });
    expect((await call("publish", { draft, message: "Move About" })).isError).toBe(false);
    // Deleting an item the file names leaves the file alone too.
    const deleted = (await call("delete_item", { collection: "staff", slug: "ann" })).json();
    expect(fake.repo.files(`goodfellow-draft-${deleted.draft}`).get("content/collections/news/welcome.json")).toContain(
      '"author": "ann"',
    );
    await call("discard_draft", { draft: deleted.draft });
    // Addresses its items could have are refused for new pages, moved pages, and new items, whatever files are in
    // its folder, since which items it has isn't known here.
    for (const refused of [
      await call("save_page", { address: "/news/welcome", blocks: [] }),
      await call("move_page", { address: "/about-us", to: "/news/welcome" }),
      await call("save_item", { collection: "staff", slug: "welcome", values: { title: "Welcome" } }),
    ]) {
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("One of News's items could have /news/");
    }
    // Moving the page above them leaves links to them as they are.
    const linked = (await call("save_menu", { menu: "main", items: [{ label: "Fair", href: "/news/fair" }] })).json();
    await call("move_page", { address: "/news", to: "/stories", draft: linked.draft });
    expect(fake.repo.files(`goodfellow-draft-${linked.draft}`).get("content/menus.json")).toContain('"/news/fair"');
    await call("discard_draft", { draft: linked.draft });
    const broken = (await call("save_menu", { menu: "main", items: [{ label: "Gone", href: "/gone" }] })).json();
    const refused = await call("publish", { draft: broken.draft, message: "Link" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("links to /gone");
  });

  it("leaves pages' addresses to pages where a sourced collection's pattern is only its item's name", async () => {
    const files = starterFiles();
    files["content/collections/people/_collection.json"] = `${JSON.stringify(
      {
        version: 1,
        name: "People",
        entryName: "Person",
        path: "/{slug}",
        fields: [{ type: "text", label: "Name", name: "title" }],
      },
      null,
      2,
    )}\n`;
    const { call } = await connect({
      files,
      description: { ...describeSite({ blocks }), collections: { people: { source: "./lib/people.ts" } } },
    });
    // A page wins over an item there, as in the admin panel, so the tools don't refuse every address of one part.
    expect((await call("save_page", { address: "/visit", blocks: [] })).isError).toBe(false);
  });

  it("checks items' values against their collection's fields", async () => {
    const { call } = await connect();
    expect((await call("save_item", { collection: "news", slug: "x", values: { colour: "red" } })).text).toContain(
      "no field colour",
    );
    expect((await call("save_item", { collection: "news", slug: "x", values: { title: "No date" } })).text).toContain(
      "needs a value for: date",
    );
    expect(
      (await call("save_item", { collection: "news", slug: "x", values: { title: "Bad date", date: "soon" } })).text,
    ).toContain("don't fit the fields");
    expect((await call("save_item", { collection: "news", slug: "Bad Name", values: {} })).text).toContain(
      "can't be an item's name",
    );
  });

  it("changes settings and menus, but not the site's address", async () => {
    const { call, fake } = await connect();
    const { draft } = (await call("update_settings", { settings: { title: "St. Joseph Parish" } })).json();
    expect(fake.repo.files(`goodfellow-draft-${draft}`).get("content/site.json")).toContain(
      '"title": "St. Joseph Parish"',
    );
    expect((await call("update_settings", { settings: { url: "https://elsewhere.example" } })).text).toContain(
      "Domain screen",
    );
    expect((await call("update_settings", { settings: { theme: "blue" } })).isError).toBe(true);

    // Where forms send answers, and what visitors are asked, are owners' to change.
    const forms = await call("update_settings", {
      settings: { forms: { service: "formspree", address: "https://evil.example" } },
    });
    expect(forms.isError).toBe(true);
    expect(forms.text).toContain("forms is changed in the admin panel's Site Settings");
    await call("save_menu", { menu: "main", items: [{ label: "Home", href: "/" }], draft });
    expect((await call("get_menus", { draft })).json().main).toEqual([{ label: "Home", href: "/" }]);
  });

  it("changes only the part of the theme and contact details it's given", async () => {
    const files = starterFiles();
    const site = JSON.parse(files["content/site.json"] ?? "{}");
    files["content/site.json"] = JSON.stringify({
      ...site,
      contact: { email: "office@example.org", phone: "555-0100" },
      theme: { ...site.theme, darkMode: true, darkColors: { primary: "#93c5fd" }, radius: "0.75rem" },
    });
    const { call, fake } = await connect({ files });
    const changed = await call("update_settings", {
      settings: { theme: { colors: { primary: "#1d4ed8" } }, contact: { phone: "555-0199", email: null } },
    });
    expect(changed.isError, changed.text).toBe(false);
    const { draft } = changed.json();
    const saved = JSON.parse(String(fake.repo.files(`goodfellow-draft-${draft}`).get("content/site.json") ?? "{}"));
    expect(saved.theme.colors.primary).toBe("#1d4ed8");
    // The rest of the colors, and the rest of the theme, stay as they were.
    for (const [name, value] of Object.entries(site.theme.colors as Record<string, string>)) {
      if (name !== "primary") expect(saved.theme.colors[name]).toBe(value);
    }
    expect(saved.theme).toMatchObject({ darkMode: true, darkColors: { primary: "#93c5fd" }, radius: "0.75rem" });
    expect(saved.theme.fonts).toEqual(site.theme.fonts);
    // A part given changes, and null takes one out.
    expect(saved.contact).toEqual({ phone: "555-0199" });
  });

  it("takes nulls out of a part the site doesn't have yet", async () => {
    const files = starterFiles();
    const { contact: _contact, ...site } = JSON.parse(files["content/site.json"] ?? "{}");
    files["content/site.json"] = JSON.stringify(site);
    const { call, fake } = await connect({ files });
    const changed = await call("update_settings", { settings: { contact: { phone: "555-0199", email: null } } });
    expect(changed.isError, changed.text).toBe(false);
    const { draft } = changed.json();
    const saved = JSON.parse(String(fake.repo.files(`goodfellow-draft-${draft}`).get("content/site.json") ?? "{}"));
    expect(saved.contact).toEqual({ phone: "555-0199" });
  });

  it("keeps the site's own fonts, which only owners add, whatever theme Claude gives", async () => {
    const files = starterFiles();
    const custom = [{ family: "Mine", files: [{ src: "/media/fonts/mine-400.woff2", weight: 400 }] }];
    const site = JSON.parse(files["content/site.json"] ?? "{}");
    files["content/site.json"] = JSON.stringify({ ...site, theme: { ...site.theme, fonts: { custom } } });
    const { call, fake } = await connect({ files });
    const { draft } = (
      await call("update_settings", {
        settings: {
          theme: {
            colors: {},
            fonts: {
              heading: "Mine",
              custom: [{ family: "Other", files: [{ src: "/media/fonts/x.woff2", weight: 400 }] }],
            },
          },
        },
      })
    ).json();
    const saved = JSON.parse(String(fake.repo.files(`goodfellow-draft-${draft}`).get("content/site.json") ?? "{}"));
    expect(saved.theme.fonts).toEqual({ heading: "Mine", custom });
  });

  it("makes and changes synced blocks, which pages place by name", async () => {
    const { call } = await connect();
    expect((await call("list_synced_blocks")).json()).toEqual([]);
    const { draft } = (
      await call("save_synced_block", { name: "mass-times", title: "Mass times", blocks: [heading("Mass times")] })
    ).json();
    expect((await call("list_synced_blocks", { draft })).json()).toEqual([
      { name: "mass-times", title: "Mass times", languages: [] },
    ]);
    expect((await call("get_synced_block", { name: "mass-times", draft })).json()).toMatchObject({
      title: "Mass times",
      blocks: [expect.objectContaining({ type: "Heading" })],
    });
    // A page places it, and publishing checks the page finds it.
    await call("save_page", {
      address: "/about",
      draft,
      blocks: [{ type: "SyncedBlock", id: "s", parent: null, slot: null, props: { block: "mass-times" } }],
    });
    // Renaming keeps its blocks.
    await call("save_synced_block", { name: "mass-times", title: "Sunday Mass times", draft });
    expect((await call("get_synced_block", { name: "mass-times", draft })).json()).toMatchObject({
      title: "Sunday Mass times",
      blocks: [expect.objectContaining({ type: "Heading" })],
    });
    const nested = await call("save_synced_block", {
      name: "loop",
      title: "Loop",
      draft,
      blocks: [{ type: "SyncedBlock", id: "s", parent: null, slot: null, props: { block: "mass-times" } }],
    });
    expect(nested.isError).toBe(true);
    expect(nested.text).toContain("can't hold another synced block");
    expect((await call("save_synced_block", { name: "Bad Name", title: "x" })).isError).toBe(true);
    const published = await call("publish", { draft, message: "Mass times on every page" });
    expect(published.isError, published.text).toBe(false);
  });

  it("reads a synced block in a language a draft adds", async () => {
    const { call, fake } = await connect();
    const { draft } = (
      await call("save_synced_block", { name: "mass-times", title: "Mass times", blocks: [heading("Mass times")] })
    ).json();
    const branch = `goodfellow-draft-${draft}`;
    const site = JSON.parse(String(fake.repo.files(branch).get("content/site.json") ?? "{}"));
    fake.repo.commit(
      [
        {
          path: "content/site.json",
          content: `${JSON.stringify({ ...site, languages: [{ code: "fr", name: "Français" }] })}\n`,
        },
      ],
      "French",
      { branch },
    );
    const saved = await call("save_synced_block", {
      name: "mass-times",
      title: "Horaires",
      language: "fr",
      blocks: [heading("Horaires")],
      draft,
    });
    expect(saved.isError, saved.text).toBe(false);
    const read = await call("get_synced_block", { name: "mass-times", language: "fr", draft });
    expect(read.isError, read.text).toBe(false);
    expect(read.json()).toMatchObject({ title: "Horaires" });
  });

  it("submits a draft for review instead of publishing it", async () => {
    const { call, fake } = await connect();
    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("About")] })).json();
    expect((await call("submit_for_review", { draft, title: "New About page" })).json()).toEqual({
      submitted: true,
      review: "https://github.com/parish/site/pull/1",
    });
    expect(fake.repo.reviews[0]).toMatchObject({ title: "New About page", branch: `goodfellow-draft-${draft}` });
  });

  it("keeps the connected person to their limits, sending the rest to the site's reviewers", async () => {
    const files = {
      ...starterFiles(),
      "content/permissions.json": JSON.stringify({
        version: 1,
        people: { editor: { pages: ["/news"] } },
        reviewers: ["owner", "editor"],
      }),
    };
    const { call, fake } = await connect({ files });
    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("About")] })).json();
    const refused = await call("publish", { draft, message: "New About page" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("the page /about");
    expect((await call("get_page", { address: "/about" })).text).toContain("About us");
    expect((await call("submit_for_review", { draft, title: "New About page" })).json()).toMatchObject({
      submitted: true,
    });
    // Never the person themselves, whom hosts won't ask.
    expect(fake.repo.reviews[0]?.reviewers).toEqual(["owner"]);

    const news = (await call("save_page", { address: "/news", blocks: [heading("News")] })).json();
    expect((await call("publish", { draft: news.draft, message: "News" })).json()).toMatchObject({ published: true });
  });

  it("refuses to publish over someone else's change to the same page", async () => {
    const { call, fake } = await connect();
    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("Mine")] })).json();
    fake.repo.write("content/pages/about.json", '{"version":1,"data":{"root":{"props":{}},"content":[]}}');
    const result = await call("publish", { draft, message: "Mine" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("would undo theirs");
  });

  it("publishes only the redirects its own page moves write", async () => {
    const files = { ...starterFiles(), "public/media/placeholder.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" };
    const { call, fake } = await connect({ files });
    // Moved twice in one draft: a redirect from each address it had.
    const moved = (await call("move_page", { address: "/about", to: "/about-us" })).json();
    await call("move_page", { address: "/about-us", to: "/team", draft: moved.draft });
    const branch = `goodfellow-draft-${moved.draft}`;
    const redirects = JSON.parse(String(fake.repo.files(branch).get("content/redirects.json")));
    expect(redirects.redirects).toEqual(
      expect.arrayContaining([
        { from: "/about", to: "/team" },
        { from: "/about-us", to: "/team" },
      ]),
    );
    const content = serializeContent({
      ...redirects,
      redirects: [...redirects.redirects, { from: "/news", to: "/team" }],
    });
    fake.repo.commit([{ path: "content/redirects.json", content }], "Add", { branch });
    const refused = await call("publish", { draft: moved.draft, message: "Move About" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("content/redirects.json");
    fake.repo.commit([{ path: "content/redirects.json", content: serializeContent(redirects) }], "Back", { branch });
    expect((await call("publish", { draft: moved.draft, message: "Move About" })).json()).toMatchObject({
      published: true,
    });
  });

  it("publishes a page it moved to an address the site had", async () => {
    const files = { ...starterFiles(), "public/media/placeholder.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" };
    const { call, fake } = await connect({ files });
    // A new page is made, then takes the place of one the draft deletes.
    const { draft } = (
      await call("save_page", { address: "/new-about", title: "About", blocks: [heading("New")] })
    ).json();
    await call("delete_page", { address: "/about", draft });
    expect((await call("move_page", { address: "/new-about", to: "/about", draft })).isError).toBe(false);
    const published = await call("publish", { draft, message: "Replace About" });
    expect(published.isError, published.text).toBe(false);
    expect(String(fake.repo.files().get("content/pages/about.json"))).toContain("New");
  });

  it("refuses to publish what someone saved to a draft without its checks", async () => {
    const { call, fake } = await connect();
    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("Mine")] })).json();
    const branch = `goodfellow-draft-${draft}`;
    fake.repo.commit([{ path: "public/media/page.html", content: "<script></script>" }], "Add", { branch });
    const media = await call("publish", { draft, message: "Mine" });
    expect(media.isError).toBe(true);
    expect(media.text).toContain("public/media/page.html");
    fake.repo.commit(
      [
        { path: "public/media/page.html", delete: true },
        { path: "package.json", content: "{}" },
      ],
      "Add",
      {
        branch,
      },
    );
    const code = await call("publish", { draft, message: "Mine" });
    expect(code.isError).toBe(true);
    expect(code.text).toContain("package.json");
    expect(fake.repo.files().has("package.json")).toBe(false);
    expect((await call("get_page", { address: "/about" })).text).toContain("About us");
  });

  it("publishes only what its own tools write, whoever put the rest in the draft", async () => {
    const raw = {
      label: "Raw HTML",
      fields: {
        html: { type: "textarea" },
        sanitize: { type: "radio", options: [{ label: "Yes", value: true }], metadata: { owners: true } },
      },
      defaultProps: { html: "", sanitize: true },
      render: () => null,
    };
    const files = starterFiles();
    files["content/pages/members.json"] =
      '{"version":1,"data":{"root":{"props":{"title":"Members","visibility":"members"}},"content":[]}}\n';
    const { call, fake } = await connect({
      files,
      description: describeSite({ blocks: { ...blocks, Raw: raw } as never }),
    });
    const settings = (await call("update_settings", { settings: { title: "St. Joseph's" } })).json();
    const branch = `goodfellow-draft-${settings.draft}`;
    const site = JSON.parse(String(fake.repo.files(branch).get("content/site.json") ?? "{}"));
    const tries: Array<[string, FileChange[]]> = [
      ["blocks/installed/raw/block.tsx", [{ path: "blocks/installed/raw/block.tsx", content: "export {};" }]],
      ["content/code/head.html", [{ path: "content/code/head.html", content: "<script></script>" }]],
      // In other letters, which a repository checked out on Windows or macOS reads as the same files.
      ["content/CODE/head.html", [{ path: "content/CODE/head.html", content: "<script></script>" }]],
      ["content/Media-storage.json", [{ path: "content/Media-storage.json", content: '{"version":1}' }]],
      ["content/\u017ftyles/custom.css", [{ path: "content/\u017ftyles/custom.css", content: "body{}" }]],
      // Only Site Settings as Goodfellow names them are Claude's to change, so the change is clearly refused.
      ["content/Site.json", [{ path: "content/Site.json", content: JSON.stringify(site) }]],
      ["content/permissions.json", [{ path: "content/permissions.json", content: '{"version":1,"editors":{}}' }]],
      [
        "content/site.json",
        [{ path: "content/site.json", content: `${JSON.stringify({ ...site, noAiTraining: true })}\n` }],
      ],
      [
        "content/pages/about.json",
        [
          {
            path: "content/pages/about.json",
            content: JSON.stringify({
              version: 1,
              data: {
                root: { props: {} },
                content: [{ type: "Raw", props: { id: "r1", html: "<b>", sanitize: false } }],
              },
            }),
          },
        ],
      ],
      ["content/pages/members.json", [{ path: "content/pages/members.json", delete: true }]],
    ];
    for (const [named, changes] of tries) {
      const { draft } = (await call("save_page", { address: "/contact", blocks: [heading("Mine")] })).json();
      fake.repo.commit(changes, "Add", { branch: `goodfellow-draft-${draft}` });
      const refused = await call("publish", { draft, message: "Mine" });
      expect(refused.isError, named).toBe(true);
      expect(refused.text).toContain(named);
      expect(refused.text).toContain("submit_for_review");
    }
    // What update_settings itself writes is Claude's to publish.
    const published = await call("publish", { draft: settings.draft, message: "Name" });
    expect(published.isError, published.text).toBe(false);
  });

  it("publishes what update_settings writes where Site settings leaves out what has a default", async () => {
    const files = starterFiles();
    files["content/site.json"] = '{\n  "version": 1,\n  "url": "https://parish.example"\n}\n';
    const { call } = await connect({ files });
    const { draft } = (await call("update_settings", { settings: { title: "St. Joseph's" } })).json();
    const published = await call("publish", { draft, message: "Name" });
    expect(published.isError, published.text).toBe(false);
  });

  it("publishes what update_settings writes on a site without a settings file", async () => {
    const files = starterFiles();
    delete files["content/site.json"];
    // Its blocks are read from where GitHub Pages publishes it.
    const { call } = await connect({ files, pages: true });
    const updated = await call("update_settings", { settings: { title: "St. Joseph's" } });
    expect(updated.isError, updated.text).toBe(false);
    const { draft } = updated.json();
    const published = await call("publish", { draft, message: "Name" });
    expect(published.isError, published.text).toBe(false);
  });

  it("keeps owners' settings of blocks only templates have, which a synced block can place", async () => {
    const card = templateOnly({
      label: "Entry card",
      fields: {
        html: { type: "textarea" },
        sanitize: { type: "radio", options: [{ label: "Yes", value: true }], metadata: { owners: true } },
      },
      defaultProps: { html: "", sanitize: true },
      render: () => null,
    } as never);
    const { call, fake } = await connect({
      description: describeSite({ blocks: { ...blocks, Card: card } as never }),
    });
    const { draft } = (await call("save_page", { address: "/contact", blocks: [heading("Mine")] })).json();
    const synced = {
      version: 1,
      title: "Card",
      data: { root: { props: {} }, content: [{ type: "Card", props: { id: "c1", html: "<b>", sanitize: false } }] },
    };
    fake.repo.commit([{ path: "content/synced-blocks/card.json", content: JSON.stringify(synced) }], "Add", {
      branch: `goodfellow-draft-${draft}`,
    });
    const refused = await call("publish", { draft, message: "Mine" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("content/synced-blocks/card.json");
  });

  it("leaves deleting and moving pages only members see to the site's owners", async () => {
    const files = starterFiles();
    files["content/pages/members.json"] =
      '{"version":1,"data":{"root":{"props":{"title":"Members","visibility":"members"}},"content":[]}}\n';
    const { call } = await connect({ files });
    for (const [tool, args] of [
      ["delete_page", { address: "/members" }],
      ["move_page", { address: "/members", to: "/everyone" }],
    ] as const) {
      const refused = await call(tool, args);
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("only for members");
    }
  });

  it("only submits for review on sites whose config turns publishing off", async () => {
    const { call } = await connect({ description: describeSite({ blocks, claude: { publish: false } }) });
    expect((await call("get_site")).json().cantPublish).toContain("turned off publishing");
    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("Mine")] })).json();
    const result = await call("publish", { draft, message: "Mine" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("submit_for_review");
    expect((await call("get_page", { address: "/about" })).text).toContain("About us");
    expect((await call("submit_for_review", { draft, title: "Mine" })).json()).toMatchObject({ submitted: true });
  });

  it("doesn't change sites built with a release it can't write for, but still reads them", async () => {
    const { call } = await connect({ description: { ...describeSite({ blocks }), goodfellow: "0.0.1" } });
    expect((await call("get_site")).json().cantChange).toContain("too old");
    expect((await call("save_page", { address: "/about", blocks: [] })).text).toContain("Updates screen");
  });
});

describe("screenshots", () => {
  it("takes the live page, or a draft's through the site's preview page", async () => {
    const taken: Array<Parameters<Screenshotter["take"]>[0]> = [];
    const screenshots: Screenshotter = {
      take: async (options) => {
        taken.push(options);
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      },
    };
    const { call } = await connect({ screenshots });
    const live = await call("screenshot", { address: "/about", width: 390 });
    expect(live.content[0]).toEqual({ type: "image", data: btoa("\x89PNG"), mimeType: "image/png" });
    expect(taken[0]).toEqual({ url: "https://parish.example/about", width: 390, dark: false });

    const { draft } = (await call("save_page", { address: "/about", blocks: [heading("Draft heading")] })).json();
    await call("screenshot", { address: "/about", draft });
    expect(taken[1]?.url).toBe("https://parish.example/admin/#/preview");
    expect(taken[1]?.width).toBe(1280);
    expect(taken[1]?.preview?.path).toBe("/about");
    expect(taken[1]?.preview?.files["content/pages/about.json"]).toContain("Draft heading");
    expect(Object.keys(taken[1]?.preview?.files ?? {})).toContain("content/site.json");

    // Dark, as visitors whose computer is set to dark see it, live and in a draft.
    await call("screenshot", { address: "/about", dark: true });
    expect(taken[2]).toEqual({ url: "https://parish.example/about", width: 1280, dark: true });
    await call("screenshot", { address: "/about", draft, dark: true });
    expect(taken[3]).toMatchObject({ dark: true, preview: { path: "/about", dark: true } });
  });

  it("takes images in the media library, and nothing else that isn't a page", async () => {
    const taken: Array<Parameters<Screenshotter["take"]>[0]> = [];
    const screenshots: Screenshotter = {
      take: async (options) => {
        taken.push(options);
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      },
    };
    const { call } = await connect({ screenshots });
    expect((await call("screenshot", { address: "/media/photo.jpg" })).isError).toBe(false);
    expect(taken).toEqual([{ url: "https://parish.example/media/photo.jpg", width: 1280, image: true, dark: false }]);
    expect((await call("screenshot", { address: "/media/missing.jpg" })).text).toContain(
      "no file at /media/missing.jpg",
    );
    expect((await call("screenshot", { address: "/media/../admin/x.png" })).text).toContain("isn't an image");
    expect((await call("screenshot", { address: "/media/notes.pdf" })).text).toContain("isn't an image");
    expect(taken).toHaveLength(1);
  });
});

/** A server for the context given, with a client to call its tools. */
async function serve(context: Parameters<typeof createGoodfellowServer>[0]) {
  const server = createGoodfellowServer({ now: () => new Date("2026-10-14T12:00:00Z"), ...context });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientTransport);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: Array<{ type: string; text?: string }>;
    };
    const text = result.content[0]?.text ?? "";
    return { isError: result.isError === true, text, json: () => JSON.parse(text) };
  };
}

describe("finding sites", () => {
  const description = describeSite({ blocks });
  const describedAt = (address: string) => async (input: RequestInfo | URL) =>
    String(input) === `${address}/goodfellow-site.json`
      ? Response.json(description)
      : new Response("Not found", { status: 404 });

  it("reads the site from where its host's Pages publishes it, when Site settings has no address", async () => {
    const files = starterFiles();
    const settings = JSON.parse(files["content/site.json"] ?? "{}");
    delete settings.url;
    files["content/site.json"] = `${JSON.stringify(settings, null, 2)}\n`;
    const fake = fakeGitHub({ repo: "parish/site", files, pages: true });
    const host = github({
      repo: "parish/site",
      signIn: false,
      fetch: fake.fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
    });
    const backend = host.signInWithToken("test-token", false);
    const call = await serve({
      sites: async () => [{ id: "github:parish/site" }],
      backend: () => backend,
      fetch: describedAt("https://parish.github.io/site"),
    });
    expect((await call("get_site")).json()).toMatchObject({ address: "https://parish.github.io/site" });
    // Asked once: what was found is remembered.
    const asked = () => fake.requests.filter((request) => new URL(request.url).pathname.endsWith("/pages")).length;
    const once = asked();
    await call("get_page", { address: "/" });
    expect(asked()).toBe(once);
  });

  it("reads a description only from the web, and no more of it than any site's", async () => {
    const at = async (url: string, fetch: (input: RequestInfo | URL) => Promise<Response>) => {
      const files = starterFiles();
      const settings = JSON.parse(files["content/site.json"] ?? "{}");
      files["content/site.json"] = `${JSON.stringify({ ...settings, url }, null, 2)}\n`;
      const fake = fakeGitHub({ repo: "parish/site", files });
      const host = github({
        repo: "parish/site",
        signIn: false,
        fetch: fake.fetch,
        storage: { local: memoryStorage(), session: memoryStorage() },
      });
      const backend = host.signInWithToken("test-token", false);
      const call = await serve({ sites: async () => [{ id: "github:parish/site" }], backend: () => backend, fetch });
      return call("get_site");
    };
    // The Site address is content, so it can't point the connector at this computer's network.
    const inside = await at("https://192.168.1.2", describedAt("https://192.168.1.2"));
    expect(inside.isError).toBe(true);
    expect(inside.text).toContain("couldn't read what blocks the site has");
    const large = await at("https://parish.example", async () =>
      Response.json(description, { headers: { "content-length": String(6 * 1024 * 1024) } }),
    );
    expect(large.isError).toBe(true);
    expect((await at("https://parish.example", describedAt("https://parish.example"))).isError).toBe(false);
  });

  it("works on several sites, each named in every call", async () => {
    const hosts = Object.fromEntries(
      ["parish/site", "parish/school"].map((repo) => {
        const fake = fakeGitHub({ repo, files: starterFiles() });
        return [
          `github:${repo}`,
          github({
            repo,
            signIn: false,
            fetch: fake.fetch,
            storage: { local: memoryStorage(), session: memoryStorage() },
          }),
        ];
      }),
    );
    const call = await serve({
      sites: async () => Object.keys(hosts).map((id) => ({ id })),
      backend: async (id) => (hosts[id] ?? hosts["github:parish/site"])?.signInWithToken("test-token", false) as never,
      fetch: describedAt("https://parish.example"),
    });
    expect((await call("list_sites")).json()).toEqual([
      { site: "github:parish/site" },
      { site: "github:parish/school" },
    ]);
    expect((await call("get_site")).text).toContain("Say which site: github:parish/site, github:parish/school");
    expect((await call("get_site", { site: "github:parish/school" })).json()).toMatchObject({
      site: "github:parish/school",
    });
  });
});

describe("a site in a folder on this computer", () => {
  async function folderSite() {
    const folder = mkdtempSync(join(tmpdir(), "goodfellow-local-"));
    cpSync(join(starter, "content"), join(folder, "content"), { recursive: true });
    const site = parseLocalSite(folder);
    if (!site) throw new Error("not a folder");
    const backend = localBackend(folder);
    const description = describeSite({ blocks });
    const fetcher = (async (input: RequestInfo | URL) =>
      String(input) === "http://localhost:4321/goodfellow-site.json"
        ? Response.json(description)
        : new Response("Not found", { status: 404 })) as typeof fetch;
    const call = await serve({
      sites: async () => [{ id: site.id }],
      backend: async () => backend,
      served: async () => servedAt(site, fetcher),
      fetch: fetcher,
    });
    return { folder, site, call };
  }

  it("is found by its full path, and read through its development server", async () => {
    expect(parseLocalSite("C:\\Sites\\parish@http://localhost:4400/")).toMatchObject({
      address: "http://localhost:4400",
    });
    expect(parseLocalSite("github:parish/site")).toBeUndefined();
    const { call, site } = await folderSite();
    expect((await call("get_site")).json()).toMatchObject({ site: site.id, address: "http://localhost:4321" });
  });

  it("keeps changes in a draft until they're published into the folder", async () => {
    const { call, folder } = await folderSite();
    const saved = (
      await call("save_page", { address: "/fair", settings: { title: "Summer fair" }, blocks: [heading("Fair")] })
    ).json();
    expect(existsSync(join(folder, "content/pages/fair.json"))).toBe(false);
    expect(existsSync(join(folder, LOCAL_DRAFT_FILE))).toBe(true);
    // One draft at a time, which Claude is told the name of.
    const second = await call("save_page", { address: "/other", settings: { title: "Other" }, blocks: [] });
    expect(second.text).toContain(`There's a draft already, ${saved.draft}`);
    expect((await call("get_page", { address: "/fair", draft: saved.draft })).json().settings.title).toBe(
      "Summer fair",
    );

    const published = (await call("publish", { draft: saved.draft, message: "Summer fair" })).json();
    expect(published.note).toContain("folder on this computer");
    expect(JSON.parse(readFileSync(join(folder, "content/pages/fair.json"), "utf8")).data.root.props.title).toBe(
      "Summer fair",
    );
    expect(existsSync(join(folder, LOCAL_DRAFT_FILE))).toBe(false);
  });

  it("says how to start the development server when it isn't running", async () => {
    const folder = mkdtempSync(join(tmpdir(), "goodfellow-local-"));
    const site = parseLocalSite(folder);
    if (!site) throw new Error("not a folder");
    await expect(servedAt(site, (async () => new Response("", { status: 404 })) as typeof fetch)).rejects.toThrow(
      "npm run dev",
    );
  });
});
