import { describe, expect, it } from "vitest";
import { movePageChanges } from "./changes.js";
import { ContentError } from "./errors.js";
import { loadSiteContent } from "./load.js";
import { REDIRECTS_FILE } from "./paths.js";
import {
  findRedirect,
  redirectFiles,
  redirectFrom,
  redirectOutputFile,
  redirectProblems,
  redirectsFollowMoves,
  redirectTarget,
  storedRedirects,
} from "./redirects.js";
import { siteSettingsSchema } from "./schemas.js";
import { serializeContent } from "./serialize.js";
import type { FileChange } from "./store.js";

const settings = siteSettingsSchema.parse({
  version: 1,
  title: "St. Joseph",
  url: "https://parish.example.org",
  language: "en",
});

function source(files: Record<string, string>) {
  return {
    read: async (path: string) => files[path],
    list: async (dir: string) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)),
  };
}

describe("redirectFrom", () => {
  it("spells old addresses one way, from paths or full addresses", () => {
    expect(redirectFrom(" /about-us/ ")).toEqual({ ok: true, path: "/about-us" });
    expect(redirectFrom("https://old.example.org/2019/05/picnic/")).toEqual({ ok: true, path: "/2019/05/picnic" });
    expect(redirectFrom("/%C3%BCber-uns")).toEqual({ ok: true, path: "/über-uns" });
    expect(redirectFrom("/News.html")).toEqual({ ok: true, path: "/News.html" });
  });

  it("refuses what a static site can't redirect", () => {
    expect(redirectFrom("")).toEqual({ ok: false, problem: "no-from" });
    expect(redirectFrom("/")).toEqual({ ok: false, problem: "home" });
    expect(redirectFrom("/index.php?page_id=5")).toEqual({ ok: false, problem: "query" });
    expect(redirectFrom("about")).toEqual({ ok: false, problem: "bad-from" });
    expect(redirectFrom("//old.example.org/a")).toEqual({ ok: false, problem: "bad-from" });
    expect(redirectFrom("/a/../b")).toEqual({ ok: false, problem: "bad-from" });
    expect(redirectFrom("/a b")).toEqual({ ok: false, problem: "bad-from" });
    expect(redirectFrom("/%E0%A4%A")).toEqual({ ok: false, problem: "bad-from" });
  });
});

describe("redirectTarget", () => {
  it("takes addresses on the site and other websites' only", () => {
    expect(redirectTarget(" /about#staff ")).toBe("/about#staff");
    expect(redirectTarget("https://example.org/new")).toBe("https://example.org/new");
    expect(redirectTarget("about")).toBeUndefined();
    expect(redirectTarget("//evil.example.org")).toBeUndefined();
    expect(redirectTarget("javascript:alert(1)")).toBeUndefined();
    // Other websites only over HTTPS.
    expect(redirectTarget("http://example.org/new")).toBeUndefined();
  });
});

describe("redirectProblems", () => {
  it("says what's wrong with each redirect", () => {
    expect(
      redirectProblems([
        { from: "/about-us", to: "/about" },
        { from: "/about-us/", to: "/contact" },
        { from: "/admin/old", to: "/" },
        { from: "/media/old.jpg", to: "/" },
        { from: "/loop", to: "/loop/?x=1" },
        { from: "/nowhere", to: "" },
        { from: "/bad", to: "mailto:office@example.org" },
      ]),
    ).toEqual([undefined, "duplicate", "reserved", "reserved", "loop", "no-to", "bad-to"]);
  });

  it("keeps old addresses off what builds write, and finds redirects that lead back to themselves", () => {
    expect(
      redirectProblems([
        { from: "/api/manifest.json", to: "/" },
        { from: "/feeds/news.rss", to: "/" },
        { from: "/media-sizes/480/a.jpg", to: "/" },
        { from: "/404.html", to: "/" },
        { from: "/a", to: "/b" },
        { from: "/b", to: "/c#top" },
        { from: "/c", to: "/a" },
        { from: "/d", to: "/a" },
      ]),
    ).toEqual(["reserved", "reserved", "reserved", "reserved", "loop", "loop", "loop", undefined]);
  });

  it("keeps old addresses off the sitemap, robots.txt, and llms.txt, which builds write", () => {
    expect(
      redirectProblems([
        { from: "/sitemap.xml", to: "/" },
        { from: "/robots.txt", to: "/" },
        { from: "/llms.txt", to: "/" },
      ]),
    ).toEqual(["reserved", "reserved", "reserved"]);
  });

  it("stores them spelled one way", () => {
    expect(storedRedirects([{ from: " https://old.example.org/about-us/ ", to: " /about " }])).toEqual([
      { from: "/about-us", to: "/about" },
    ]);
  });
});

describe("redirectFiles", () => {
  const content = {
    settings,
    redirects: [
      { from: "/about-us", to: "/about" },
      { from: "/news.html", to: "https://news.example.org/" },
      { from: "/about", to: "/elsewhere" },
      { from: "/broken", to: "nowhere" },
    ],
  };

  it("shows the site's dark colors on a computer set to dark, only where the site has dark mode", () => {
    const [light] = redirectFiles(content, { taken: [] }).map((file) => file.content);
    expect(light).not.toContain("color-scheme");
    const dark = redirectFiles(
      { ...content, settings: { ...settings, theme: { ...settings.theme, darkMode: true } } },
      { taken: [] },
    )[0]?.content;
    expect(dark).toContain('<meta name="color-scheme" content="light dark">');
    expect(dark).toContain(
      "@media (prefers-color-scheme: dark){body{color:#fafafa!important;background:#0a0a0a!important}",
    );
  });

  it("writes a page at each old address that sends visitors on, leaving out ones a page has", () => {
    const files = redirectFiles(content, { taken: ["/", "/about"] });
    expect(files.map((file) => file.path)).toEqual(["/about-us/index.html", "/news.html"]);
    const [page, external] = files.map((file) => file.content);
    expect(page).toContain('<meta http-equiv="refresh" content="0; url=/about/">');
    expect(page).toContain('<link rel="canonical" href="https://parish.example.org/about/">');
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain('<html lang="en">');
    // Replaces itself in the browser's history, so Back skips it, keeping what's after # of the old address.
    expect(page).toContain('<script>location.replace("/about/" + location.hash);</script>');
    expect(page).toContain('This page has moved to <a href="/about/" style="color:#171717">/about</a>.');
    expect(external).toContain('<link rel="canonical" href="https://news.example.org/">');
  });

  it("leaves out an old address that's a page's in other capitals, which would take its place on some hosts", () => {
    const files = redirectFiles(
      {
        ...content,
        redirects: [
          { from: "/About", to: "/about-us" },
          { from: "/Media/a.jpg", to: "/" },
          { from: "/Old", to: "/a" },
          { from: "/old", to: "/b" },
        ],
      },
      { taken: ["/", "/about"] },
    );
    // The first of two that differ only in capitals, which would be one file there.
    expect(files.map((file) => file.from)).toEqual(["/Old"]);
  });

  it("names the page it goes to, in the site's own words and colors", () => {
    const [file] = redirectFiles({
      ...content,
      settings: { ...settings, theme: { ...settings.theme, colors: { primary: "#153823", background: "#f5ece2" } } },
      redirectMessage: "Diese Seite ist umgezogen: {page}",
      pages: [
        {
          path: "/about",
          file: "content/pages/about.json",
          content: { version: 1, data: { root: { props: { title: "Über uns" } }, content: [] } },
        },
      ],
    });
    expect(file?.content).toContain('Diese Seite ist umgezogen: <a href="/about/" style="color:#153823">Über uns</a>');
    expect(file?.content).toContain("background:#f5ece2");
    expect(file?.content).toContain('<p style="margin:0 0 .5rem;font-weight:600">St. Joseph</p>');
  });

  it("adds the base path to addresses on the site", () => {
    const [file] = redirectFiles(content, { taken: ["/about"], base: "/parish/" });
    expect(file?.content).toContain('content="0; url=/parish/about/"');
    expect(file?.content).toContain('href="https://parish.example.org/about/"');
  });

  it("escapes what it writes into the page", () => {
    const [file] = redirectFiles({
      settings,
      redirects: [{ from: "/a", to: '/b"></script><script>alert(1)' }],
      redirectMessage: "<b>{page}</b>",
    });
    expect(file?.content).toContain("/b&quot;&gt;&lt;/script&gt;&lt;script&gt;alert(1)");
    expect(file?.content).toContain('location.replace("/b\\">\\u003c/script>\\u003cscript>alert(1)/"');
    expect(file?.content).toContain("&lt;b&gt;<a ");
    expect(file?.content?.split("<script>")).toHaveLength(2);
  });

  it("finds the redirect for an address", () => {
    expect(findRedirect(content, "/about-us/")).toEqual({ from: "/about-us", to: "/about" });
    expect(findRedirect(content, "/broken")).toBeUndefined();
    expect(findRedirect(content, "/missing")).toBeUndefined();
  });

  it("names the old address's file", () => {
    expect(redirectOutputFile("/2019/05/picnic")).toBe("2019/05/picnic/index.html");
    expect(redirectOutputFile("/news.HTM")).toBe("news.HTM");
  });
});

describe("loading redirects", () => {
  it("loads content/redirects.json, and reports redirects that can't work", async () => {
    const files = {
      "content/redirects.json": '{\n  "version": 1,\n  "redirects": [{ "from": "/old", "to": "/new" }]\n}\n',
    };
    expect((await loadSiteContent(source(files))).redirects).toEqual([{ from: "/old", to: "/new" }]);
    expect((await loadSiteContent(source({}))).redirects).toEqual([]);

    const bad = { "content/redirects.json": '{ "version": 1, "redirects": [{ "from": "/", "to": "/new" }] }' };
    const error = await loadSiteContent(source(bad)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ContentError);
    expect((error as ContentError).problems).toEqual([
      {
        file: "content/redirects.json",
        message: 'has a redirect from "/" to "/new" that is from the home page, which can\'t be redirected.',
      },
    ]);
  });
});

describe("redirectsFollowMoves", () => {
  const file = (redirects: Array<{ from: string; to: string }>, message?: string) =>
    serializeContent({ version: 1, redirects, ...(message !== undefined && { message }) });
  const page = serializeContent({ version: 1, data: { root: { props: { title: "A page" } }, content: [] } });
  const site = {
    "content/pages/about.json": page,
    "content/pages/contact.json": page,
    "content/pages/news.json": page,
    [REDIRECTS_FILE]: file([{ from: "/old", to: "/about#team" }], "Moved to {page}. "),
  };
  // The draft's changes once its pages move, as move_page writes them.
  async function moving(
    start: Record<string, string>,
    moves: Array<[from: string, to: string, redirect?: boolean]>,
    files = start,
  ) {
    const draft: Record<string, string> = { ...start };
    for (const [from, to, redirect = true] of moves) {
      const content = await loadSiteContent(source(draft));
      const moved = content.pages.find((candidate) => candidate.path === from);
      if (!moved) throw new Error(`No page at ${from}`);
      for (const change of movePageChanges(content, moved, to, { redirect })) {
        if ("delete" in change) delete draft[change.path];
        else if ("content" in change) draft[change.path] = change.content;
      }
    }
    return Object.keys({ ...files, ...draft })
      .filter((path) => files[path] !== draft[path])
      .map((path): FileChange => (path in draft ? { path, content: draft[path] ?? "" } : { path, delete: true }));
  }
  const redirectsIn = (changes: FileChange[]) => {
    const change = changes.find(({ path }) => path === REDIRECTS_FILE);
    return change && "content" in change ? change.content : undefined;
  };
  const follows = (files: Record<string, string>, after: string | undefined, changes: FileChange[]) =>
    redirectsFollowMoves(files[REDIRECTS_FILE], after, changes, async (path) => path in files);
  // The changes with the redirects file as given.
  const withRedirects = (changes: FileChange[], redirects: string) => [
    ...changes.filter(({ path }) => path !== REDIRECTS_FILE),
    { path: REDIRECTS_FILE, content: redirects },
  ];

  it("takes the redirects page moves write, however many there are", async () => {
    for (const moves of [
      [["/about", "/about-us"]],
      // Moved twice: a redirect from each address it had, and the one to it goes to where it is now.
      [
        ["/about", "/about-us"],
        ["/about-us", "/team"],
      ],
      [
        ["/about", "/about-us"],
        ["/news", "/stories"],
      ],
      // Without a redirect from the old address, the one that went there still follows the page.
      [["/about", "/about-us", false]],
    ] as Array<Array<[string, string, boolean?]>>) {
      const changes = await moving(site, moves);
      expect(await follows(site, redirectsIn(changes), changes)).toBe(true);
    }
    // With no file before.
    const { [REDIRECTS_FILE]: _none, ...bare } = site;
    const changes = await moving(bare, [["/about", "/about-us"]]);
    expect(await follows(bare, redirectsIn(changes), changes)).toBe(true);
  });

  // The changes of a draft that deletes some of the site's pages, then moves others.
  const replacing = (deleted: string[], moves: Array<[from: string, to: string, redirect?: boolean]>, files = site) => {
    const draft: Record<string, string> = { ...files };
    for (const path of deleted) delete draft[path];
    return moving(draft, moves, files);
  };

  it("takes the redirects of a page moved to an address the site had", async () => {
    const named = {
      ...site,
      "content/pages/about.json": page.replace("A page", "About"),
      "content/pages/news.json": page.replace("A page", "News"),
    };
    for (const [deleted, moves] of [
      // One page takes another's place, once that one is deleted or has moved away.
      [["content/pages/about.json"], [["/news", "/about"]]],
      [
        [],
        [
          ["/about", "/old-about"],
          ["/news", "/about"],
        ],
      ],
      // Two swap addresses, through one only the draft had.
      [
        [],
        [
          ["/about", "/between"],
          ["/news", "/about"],
          ["/between", "/news"],
        ],
      ],
      // A page moves away and back, with a redirect from where it was meanwhile or without.
      [
        [],
        [
          ["/about", "/between"],
          ["/between", "/about"],
        ],
      ],
      [
        [],
        [
          ["/about", "/between"],
          ["/between", "/about", false],
        ],
      ],
    ] as Array<[string[], Array<[string, string, boolean?]>]>) {
      const changes = await replacing(deleted, moves, named);
      expect(await follows(named, redirectsIn(changes) ?? named[REDIRECTS_FILE], changes), JSON.stringify(moves)).toBe(
        true,
      );
    }
  });

  it("takes a page's move back to an address that has a redirect to it, with one of its own or without", async () => {
    const back = { ...site, [REDIRECTS_FILE]: file([{ from: "/about-us", to: "/about" }]) };
    const sent = await moving(back, [["/about", "/about-us"]]);
    expect(JSON.parse(redirectsIn(sent) ?? "{}").redirects).toEqual([{ from: "/about", to: "/about-us" }]);
    expect(await follows(back, redirectsIn(sent), sent)).toBe(true);
    // The only redirect goes, and the file with it.
    const plain = await moving(back, [["/about", "/about-us", false]]);
    expect(plain).toContainEqual({ path: REDIRECTS_FILE, delete: true });
    expect(await follows(back, undefined, plain)).toBe(true);
  });

  it("refuses redirects no move writes", async () => {
    const changes = await moving(site, [
      ["/about", "/about-us"],
      ["/news", "/stories"],
    ]);
    const moved = (redirects: Array<{ from: string; to: string }>) =>
      follows(site, file(redirects, "Moved to {page}."), withRedirects(changes, file(redirects, "Moved to {page}.")));
    const old = { from: "/old", to: "/about-us#team" };
    const about = { from: "/about", to: "/about-us" };
    const news = { from: "/news", to: "/stories" };
    const fine = [old, about, news];
    expect(await moved(fine)).toBe(true);
    // Swapped between the moved pages, or keeping less of where it went.
    expect(await moved([old, { from: "/about", to: "/stories" }, { from: "/news", to: "/about-us" }])).toBe(false);
    expect(await moved([{ from: "/old", to: "/stories" }, about, news])).toBe(false);
    expect(await moved([{ from: "/old", to: "/about-us#staff" }, about, news])).toBe(false);
    // To another website, from a page the site keeps, or to a page that was there already.
    expect(await moved([old, { from: "/about", to: "https://example.com/" }, news])).toBe(false);
    expect(await moved([...fine, { from: "/contact", to: "/about-us" }])).toBe(false);
    expect(await moved([old, { from: "/about", to: "/contact" }, news])).toBe(false);
    // Taking one away, or the whole file.
    expect(await moved([about, news])).toBe(false);
    expect(await follows(site, undefined, withRedirects(changes, ""))).toBe(false);
    // Another message, or one that isn't the file.
    expect(await follows(site, file(fine, "Gone to {page}"), changes)).toBe(false);
    expect(await follows(site, "not JSON", changes)).toBe(false);
  });

  it("refuses a redirect from an address a folder's page has on the site", async () => {
    const folders = { ...site, "content/pages/events/index.json": page };
    const changes = await moving(folders, [["/about", "/about-us"]]);
    const redirects = [...JSON.parse(redirectsIn(changes) ?? "{}").redirects, { from: "/events", to: "/about-us" }];
    const after = file(redirects, "Moved to {page}. ");
    expect(await follows(folders, after, withRedirects(changes, after))).toBe(false);
    expect(await follows(site, after, withRedirects(changes, after))).toBe(true);
  });

  it("takes the redirect a move writes for a page the draft made", async () => {
    const made = { ...site, "content/pages/fresh.json": page };
    // The site never had it, so the draft neither adds nor deletes its first file.
    const changes = (await moving(made, [["/fresh", "/final"]])).filter(
      ({ path }) => path !== "content/pages/fresh.json",
    );
    expect(redirectsIn(changes)).toContain("/fresh");
    expect(await follows(site, redirectsIn(changes), changes)).toBe(true);
  });

  it("refuses redirects to and from pages the draft doesn't write", async () => {
    const news: FileChange = { path: "content/pages/news.json", delete: true };
    const contact: FileChange = { path: "content/pages/contact.json", content: page };
    const about: FileChange = { path: "content/pages/about.json", content: page };
    const after = (...added: Array<{ from: string; to: string }>) =>
      file([...JSON.parse(site[REDIRECTS_FILE]).redirects, ...added], "Moved to {page}.");
    const redirect = after({ from: "/news", to: "/contact" });
    expect(await follows(site, redirect, [news])).toBe(false);
    // What moving News to a deleted Contact's address leaves, and nothing else in a draft tells the two apart.
    expect(await follows(site, redirect, [news, contact])).toBe(true);
    // From a page the draft only changes, or deletes along with where it goes.
    expect(await follows(site, redirect, [{ path: news.path, content: page }, contact])).toBe(false);
    expect(await follows(site, redirect, [news, { path: contact.path, delete: true }])).toBe(false);
    // From an address no page had, to one that isn't a page the site has, or keeps.
    expect(await follows(site, after({ from: "/new", to: "/contact" }), [])).toBe(true);
    for (const to of ["/nowhere", "//contact", "/contact/", "/contact?x", "https://example.com/", "/news"]) {
      expect(await follows(site, after({ from: "/new", to }), [news]), to).toBe(false);
    }
    // One that went to a page the draft leaves alone, or that goes to one it leaves alone now.
    const other = (to: string) => file([{ from: "/old", to: `${to}#team` }], "Moved to {page}.");
    expect(await follows(site, other("/contact"), [contact])).toBe(false);
    expect(await follows(site, other("/contact"), [about])).toBe(false);
    // One that leads back to itself, or two that lead to each other, at addresses that have pages too.
    const old: FileChange = { path: "content/pages/old.json", content: page };
    expect(await follows(site, other("/old"), [old, about])).toBe(false);
    const two = {
      ...site,
      [REDIRECTS_FILE]: file([
        { from: "/old", to: "/about" },
        { from: "/older", to: "/news" },
      ]),
    };
    const older: FileChange = { path: "content/pages/older.json", content: page };
    const each = [old, older, about, { path: news.path, content: page }];
    const crossed = file([
      { from: "/old", to: "/older" },
      { from: "/older", to: "/old" },
    ]);
    expect(await follows(two, crossed, each)).toBe(false);
    // A page file whose name is no page's address, beside a move.
    const moved = await moving(site, [["/about", "/about-us"]]);
    const named = [...moved, { path: "content/pages/Draft Notes.json", content: page }];
    expect(await follows(site, redirectsIn(moved), named)).toBe(false);
  });
});
