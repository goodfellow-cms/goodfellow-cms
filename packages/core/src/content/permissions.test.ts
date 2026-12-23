import { describe, expect, it } from "vitest";
import { type ContentSource, loadSiteContent } from "./load.js";
import {
  type EditorLimits,
  limitsContent,
  limitsFor,
  mayChangeLayout,
  mayChangePage,
  outsideLimits,
  permissionsFileChange,
  readPermissions,
  reviewersFor,
} from "./permissions.js";
import { serializeContent } from "./serialize.js";

function memorySource(files: Record<string, unknown>): ContentSource {
  const text = Object.fromEntries(
    Object.entries(files).map(([path, value]) => [path, typeof value === "string" ? value : JSON.stringify(value)]),
  );
  return {
    read: async (path) => text[path],
    list: async (dir) => Object.keys(text).filter((path) => path.startsWith(`${dir}/`)),
  };
}

const page = (title: string, extra: Record<string, unknown> = {}) => ({
  version: 1,
  ...extra,
  data: { root: { props: { title } }, content: [] },
});

const menus = { version: 1, menus: { main: [{ label: "Home", href: "/" }] }, languages: { es: { main: [] } } };

const FILES = {
  "content/site.json": { version: 1, title: "Parish", language: "en", languages: [{ code: "es" }] },
  "content/pages/index.json": page("Home"),
  "content/pages/news.json": page("News"),
  "content/pages/news/2026.json": page("2026"),
  "content/pages/about.json": page("About"),
  "content/pages/es/noticias.json": page("Noticias", { translationOf: "/news" }),
  "content/menus.json": menus,
  "content/collections/events/_collection.json": {
    version: 1,
    name: "Events",
    entryName: "Event",
    fields: [{ name: "title", label: "Title", type: "text" }],
  },
  "content/collections/events/picnic.json": { version: 1, fields: { title: "Picnic" } },
  "content/collections/events/picnic-es.json": { version: 1, inLanguage: "es", fields: { title: "Picnic" } },
  "content/permissions.json": {
    version: 1,
    people: { Maria: { pages: ["/news"], collections: ["events"], menus: true, languages: ["en"] } },
  },
};

const site = () => loadSiteContent(memorySource(FILES));

const write = (path: string, value: unknown) => ({ path, content: serializeContent(value) });

describe("editors' permissions", () => {
  it("are loaded from the site, and found by sign-in name whatever its case", async () => {
    const content = await site();
    const limits = limitsFor(content.permissions, "maria");
    expect(limits?.pages).toEqual(["/news"]);
    expect(limitsFor(content.permissions, "olivia")).toBeUndefined();
    expect(limitsFor(undefined, "maria")).toBeUndefined();
  });

  it("let someone change pages in their sections, and the translations of those, in their languages", async () => {
    const content = await site();
    const maria = limitsFor(content.permissions, "maria");
    const at = (path: string) => content.pages.find((found) => found.path === path) ?? { path };
    expect(mayChangePage(content, maria, at("/news"))).toBe(true);
    expect(mayChangePage(content, maria, at("/news/2026"))).toBe(true);
    expect(mayChangePage(content, maria, at("/about"))).toBe(false);
    expect(mayChangePage(content, maria, at("/newsletter"))).toBe(false);
    // Spanish isn't one of Maria's languages, though the page translates hers.
    expect(mayChangePage(content, maria, at("/es/noticias"))).toBe(false);
    expect(mayChangePage(content, { pages: ["/news"] }, at("/es/noticias"))).toBe(true);
    expect(mayChangePage(content, undefined, at("/about"))).toBe(true);
    expect(mayChangeLayout(content, maria)).toBe(false);
    expect(mayChangeLayout(content, { layout: true })).toBe(true);
  });

  it("count what a page translates only for a translation of a main language's page", async () => {
    const content = await site();
    const news = { pages: ["/news"] };
    const spanishNews = { pages: ["/es/noticias"] };
    // A page in the main language translates nothing, whatever it says.
    expect(mayChangePage(content, news, { path: "/about", content: { translationOf: "/news" } })).toBe(false);
    // Nor does naming another language's page make it one's own.
    expect(mayChangePage(content, spanishNews, { path: "/es/sobre", content: { translationOf: "/es/noticias" } })).toBe(
      false,
    );
    expect(mayChangePage(content, news, { path: "/es/2026", content: { translationOf: "/news/2026" } })).toBe(true);
    expect(
      outsideLimits(content, news, [write("content/pages/about.json", page("About", { translationOf: "/news" }))]),
    ).toEqual([{ path: "content/pages/about.json", kind: "page", address: "/about" }]);
  });

  it("allow no page or item in another spelling, which would replace one the limits don't cover", async () => {
    const content = await site();
    const everything = { pages: ["/"] };
    expect(outsideLimits(content, everything, [write("content/pages/about.json", page("About"))])).toEqual([]);
    for (const path of ["content/PAGES/about.json", "content/collections/news/First.md", "content/Menus.json"]) {
      expect(outsideLimits(content, everything, [{ path, delete: true }]), path).toEqual([{ path, kind: "other" }]);
    }
  });

  it("count a translation only of a page the site has, and only one in each language", async () => {
    const content = await site();
    const news = { pages: ["/news"] };
    // /es/noticias translates /news, so another Spanish page saying so is outside, wherever it is.
    expect(mayChangePage(content, news, { path: "/es/noticias", content: { translationOf: "/news" } })).toBe(true);
    expect(mayChangePage(content, news, { path: "/es/admisiones", content: { translationOf: "/news" } })).toBe(false);
    expect(mayChangePage(content, news, { path: "/es/x", content: { translationOf: "/news/nothing" } })).toBe(false);
    // Two new pages in one publish can't both be the translation.
    const twice = [
      write("content/pages/es/a.json", page("A", { translationOf: "/news/2026" })),
      write("content/pages/es/b.json", page("B", { translationOf: "/news/2026" })),
    ];
    expect(outsideLimits(content, news, twice).map((problem) => problem.path)).toEqual([
      "content/pages/es/a.json",
      "content/pages/es/b.json",
    ]);
    expect(outsideLimits(content, news, twice.slice(0, 1))).toEqual([]);
    // Reading only what the changes need finds the page translated and its other translations.
    const source = memorySource(FILES);
    const another = [write("content/pages/es/admisiones.json", page("Admisiones", { translationOf: "/news" }))];
    expect(outsideLimits(await limitsContent(source, another), news, another)).toEqual([
      { path: "content/pages/es/admisiones.json", kind: "page", address: "/es/admisiones" },
    ]);
    const first = [write("content/pages/es/2026.json", page("2026", { translationOf: "/news/2026" }))];
    expect(outsideLimits(await limitsContent(source, first), news, first)).toEqual([]);
    // Deleting a translation reads the page it translated, as the page was.
    const deleted = [{ path: "content/pages/es/noticias.json", delete: true as const }];
    expect(outsideLimits(await limitsContent(source, deleted), news, deleted)).toEqual([]);
    expect(outsideLimits(content, news, deleted)).toEqual([]);
  });

  it("find the page a translation names in either of its files, and a regional language's pages", async () => {
    const regional = memorySource({
      "content/site.json": { version: 1, title: "Parish", language: "en", languages: [{ code: "pt-BR" }] },
      "content/pages/index.json": page("Home"),
      "content/pages/events/index.json": page("Events"),
      "content/pages/pt-br/eventos.json": page("Eventos", { translationOf: "/events" }),
    });
    const events = { pages: ["/events"] };
    const again = [write("content/pages/pt-br/outros.json", page("Outros", { translationOf: "/events" }))];
    expect(outsideLimits(await limitsContent(regional, again), events, again)).toEqual([
      { path: "content/pages/pt-br/outros.json", kind: "page", address: "/pt-br/outros" },
    ]);
    const edited = [write("content/pages/pt-br/eventos.json", page("Eventos!", { translationOf: "/events" }))];
    expect(outsideLimits(await limitsContent(regional, edited), events, edited)).toEqual([]);
  });

  it("find each change outside someone's limits", async () => {
    const content = await site();
    const maria = limitsFor(content.permissions, "maria");
    expect(
      outsideLimits(content, maria, [
        write("content/pages/news.json", page("News!")),
        write("content/pages/news/2027.json", page("2027")),
        write("content/collections/events/picnic.json", { version: 1, fields: { title: "Big picnic" } }),
      ]),
    ).toEqual([]);
    expect(
      outsideLimits(content, maria, [
        write("content/pages/about.json", page("About us")),
        write("content/collections/events/picnic-es.json", { version: 1, inLanguage: "es", fields: { title: "x" } }),
        write("content/collections/events/_collection.json", {}),
        { path: "public/media/photo.jpg", bytes: new Uint8Array([1]) },
        write("content/layout/header.json", { version: 1, data: { root: {}, content: [] } }),
        write("content/site.json", { version: 1, title: "Parish!" }),
        write("content/permissions.json", { version: 1, people: {} }),
      ]).map((problem) => [problem.kind, problem.path]),
    ).toEqual([
      ["page", "content/pages/about.json"],
      ["entry", "content/collections/events/picnic-es.json"],
      ["other", "content/collections/events/_collection.json"],
      ["media", "public/media/photo.jpg"],
      ["layout", "content/layout/header.json"],
      ["other", "content/site.json"],
      ["other", "content/permissions.json"],
    ]);
  });

  it("check pages and items as they were and as they'd be, so moving one out of someone's limits is outside", async () => {
    const content = await site();
    const maria = limitsFor(content.permissions, "maria");
    const moved = [
      { path: "content/pages/news/2026.json", delete: true as const },
      write("content/pages/past.json", page("2026")),
    ];
    expect(outsideLimits(content, maria, moved).map((problem) => problem.path)).toEqual(["content/pages/past.json"]);
    // Making her item Spanish, which isn't hers.
    const translated = write("content/collections/events/picnic.json", {
      version: 1,
      inLanguage: "es",
      fields: { title: "Picnic" },
    });
    expect(outsideLimits(content, maria, [translated])).toHaveLength(1);
  });

  it("count an item that can't be read, or is in no collection, as outside", async () => {
    const content = await site();
    const maria = limitsFor(content.permissions, "maria");
    const changes = [
      { path: "content/collections/events/broken.json", content: "{ not json" },
      // A Markdown item in a collection of JSON items, which loading the site would refuse.
      { path: "content/collections/events/talk.md", content: "---\ntitle: Talk\n---\n" },
      { path: "content/collections/events/photo.json", bytes: new Uint8Array([1]) },
    ];
    expect(outsideLimits(content, maria, changes).map((problem) => problem.path)).toEqual(
      changes.map((change) => change.path),
    );
    expect(outsideLimits(await limitsContent(memorySource(FILES), changes), maria, changes)).toHaveLength(3);
    // Deleting one of hers is hers.
    expect(outsideLimits(content, maria, [{ path: "content/collections/events/picnic.json", delete: true }])).toEqual(
      [],
    );
  });

  it("check a page's other file at the same address as the page that has it", async () => {
    const files = { ...FILES, "content/pages/es/about.json": page("Acerca", { translationOf: "/about" }) };
    const content = await loadSiteContent(memorySource(files));
    const limits = { pages: ["/news"], languages: ["en", "es"] } as EditorLimits;
    // `es/about/index.json` serves /es/about, as `es/about.json` does, which translates a page that isn't hers: naming
    // one of hers as what it translates doesn't make the page there hers.
    const changes = [write("content/pages/es/about/index.json", page("Acerca", { translationOf: "/news/2026" }))];
    expect(outsideLimits(content, limits, changes).map((problem) => problem.path)).toEqual([
      "content/pages/es/about/index.json",
    ]);
    expect(
      outsideLimits(await limitsContent(memorySource(files), changes), limits, changes).map((problem) => problem.path),
    ).toEqual(["content/pages/es/about/index.json"]);
  });

  it("check menus by the languages a change touches", async () => {
    const content = await site();
    const maria = limitsFor(content.permissions, "maria");
    const english = { ...menus, menus: { main: [{ label: "Start", href: "/" }] } };
    const spanish = { ...menus, languages: { es: { main: [{ label: "Inicio", href: "/es" }] } } };
    expect(outsideLimits(content, maria, [write("content/menus.json", english)])).toEqual([]);
    expect(outsideLimits(content, maria, [write("content/menus.json", spanish)])).toEqual([
      { path: "content/menus.json", kind: "menus" },
    ]);
    expect(
      outsideLimits(content, { pages: ["/"] } as EditorLimits, [write("content/menus.json", english)]),
    ).toHaveLength(1);
  });

  it("are checked the same from only the files changes touch", async () => {
    const content = await site();
    const source = memorySource(FILES);
    const maria = limitsFor(await readPermissions(source), "Maria");
    expect(maria).toEqual(limitsFor(content.permissions, "Maria"));
    const changes = [
      write("content/pages/news.json", page("News!")),
      { path: "content/pages/news/2026.json", delete: true as const },
      write("content/pages/past.json", page("2026")),
      write("content/pages/es/noticias.json", page("Noticias!", { translationOf: "/news" })),
      write("content/pages/about.json", page("About us")),
      write("content/collections/events/picnic.json", { version: 1, inLanguage: "es", fields: { title: "Picnic" } }),
      write("content/collections/events/picnic-es.json", { version: 1, inLanguage: "es", fields: { title: "x" } }),
      write("content/menus.json", { ...menus, languages: { es: { main: [{ label: "Inicio", href: "/es" }] } } }),
      write("content/layout/header.json", { version: 1, data: { root: {}, content: [] } }),
      write("content/site.json", { version: 1, title: "Parish!" }),
    ];
    const read: string[] = [];
    const counting: ContentSource = {
      ...source,
      read: (path) => {
        read.push(path);
        return source.read(path);
      },
    };
    expect(outsideLimits(await limitsContent(counting, changes), maria, changes)).toEqual(
      outsideLimits(content, maria, changes),
    );
    expect(read).not.toContain("content/pages/index.json");
    expect(await readPermissions(memorySource({}))).toBeUndefined();
  });

  it("leave people without limits to change everything their role allows", async () => {
    const content = await site();
    expect(outsideLimits(content, undefined, [write("content/site.json", { version: 1 })])).toEqual([]);
  });

  it("ask the reviewers they name, or else every owner", () => {
    expect(reviewersFor({ people: {}, reviewers: ["olivia"] }, ["maria", "olivia"])).toEqual(["olivia"]);
    expect(reviewersFor({ people: {} }, ["maria", "olivia"])).toEqual(["maria", "olivia"]);
    expect(reviewersFor(undefined, ["olivia"])).toEqual(["olivia"]);
  });

  it("are written in canonical form, people in order", () => {
    const change = permissionsFileChange({ people: { zoe: { media: true }, adam: { pages: ["/"] } } });
    expect(change).toEqual({
      path: "content/permissions.json",
      content: serializeContent({ version: 1, people: { adam: { pages: ["/"] }, zoe: { media: true } } }),
    });
  });
});
