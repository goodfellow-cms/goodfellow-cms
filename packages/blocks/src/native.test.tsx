// @vitest-environment happy-dom
import { resolve } from "node:path";
import { defineConfig, loadSiteContent, shownContent, sitePages, todayIn } from "@goodfellow-cms/core";
import { fileSystemSource } from "@goodfellow-cms/core/node";
import { type SearchFile, siteSearch } from "@goodfellow-cms/core/site-search";
import { classStyle, GoodfellowPage, GoodfellowSite, memoryStorage, nativeTheme } from "@goodfellow-cms/expo";
import { contentApi } from "@goodfellow-cms/react/server";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { highlightedCode } from "./code-data.js";
import { blocks, categories } from "./index.js";
import { nativeBlocks } from "./native.js";

// The same search, counted, so a test can say how often an index is built.
vi.mock("@goodfellow-cms/core/site-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@goodfellow-cms/core/site-search")>();
  return { ...actual, siteSearch: vi.fn(actual.siteSearch) };
});

// Tests run in the package's folder; happy-dom gives modules web addresses, not files.
const STARTER = resolve(process.cwd(), "../../templates/starter");
const SITE = "https://parish.example/";

/** The starter's content API, as `goodfellow build` writes it, served by a fake of its address. */
async function starterApi(): Promise<typeof fetch> {
  const config = defineConfig({ blocks, categories });
  const content = shownContent(await loadSiteContent(fileSystemSource(STARTER)), new Date());
  const files = await contentApi(
    config,
    content,
    sitePages(content, todayIn(content.settings.timeZone), config.blocks),
  );
  const served = new Map(files.map((file) => [new URL(file.path.slice(1), SITE).href, file.content]));
  return (async (input: RequestInfo | URL) => {
    const text = served.get(String(input));
    return text === undefined ? new Response("Not found", { status: 404 }) : new Response(text);
  }) as typeof fetch;
}

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

async function shown(path: string, fetcher: typeof fetch): Promise<HTMLElement> {
  const element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  await act(async () => {
    root?.render(
      <GoodfellowSite site={SITE} storage={memoryStorage()} blocks={nativeBlocks} fetch={fetcher}>
        <GoodfellowPage path={path} />
      </GoodfellowSite>,
    );
  });
  for (let tries = 0; tries < 100 && !element.textContent?.trim(); tries++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
  // A moment more, for the page's own loading after the site's.
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  return element;
}

describe("nativeBlocks", () => {
  it("has a native version of every built-in block, by the same names", () => {
    expect(Object.keys(nativeBlocks).sort()).toEqual(Object.keys(blocks).sort());
  });

  it("draws the starter's pages from its content API, with no block left out", async () => {
    const fetcher = await starterApi();
    for (const path of ["/", "/about", "/news"]) {
      const page = await shown(path, fetcher);
      const text = page.textContent ?? "";
      expect(text.length, path).toBeGreaterThan(20);
      expect(text, path).not.toContain("Open this page on the website");
      act(() => root?.unmount());
      root = undefined;
    }
  });

  it("draws the home page's heading and the header's site name", async () => {
    const page = await shown("/", await starterApi());
    const headings = [...page.querySelectorAll('[role="heading"]')].map((heading) => heading.textContent);
    expect(headings.length).toBeGreaterThan(0);
    expect(page.textContent).toContain("My site");
  });
});

/** The home page with its blocks' Style settings changed, by block id. */
function withClasses(fetcher: typeof fetch, classes: Record<string, string>): typeof fetch {
  const restyle = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(restyle);
    if (!value || typeof value !== "object") return value;
    const object = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, restyle(inner)]));
    const props = object.props as Record<string, unknown> | undefined;
    if (props && typeof props.id === "string" && classes[props.id] !== undefined) props.className = classes[props.id];
    return object;
  };
  return (async (input: RequestInfo | URL) => {
    const response = await fetcher(input);
    if (!String(input).endsWith("/api/pages/index.json")) return response;
    return new Response(JSON.stringify(restyle(await response.json())));
  }) as typeof fetch;
}

/** The starter's content API with a Search block first on the home page, and, with `index`, a search index for apps. */
function withSearch(fetcher: typeof fetch, index?: SearchFile, name = "en.0123456789abcdef.json"): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const address = String(input);
    if (index && address.endsWith(`/api/search/${name}`)) return new Response(JSON.stringify(index));
    const response = await fetcher(input);
    if (address.endsWith("/api/manifest.json") && index) {
      const manifest = await response.json();
      manifest.languages.en.search = { file: `search/${name}`, hash: "index" };
      return new Response(JSON.stringify(manifest));
    }
    if (!address.endsWith("/api/pages/index.json")) return response;
    const page = await response.json();
    page.data.content.unshift({
      type: "Search",
      props: {
        id: "Search-1",
        label: "Search this site",
        placeholder: "Search",
        noResults: "Nothing matches {query}.",
        unavailable: "",
        className: "",
      },
    });
    return new Response(JSON.stringify(page));
  }) as typeof fetch;
}

/** Types `query` into the page's search box, and gives the box's text once it has settled. */
async function typed(page: HTMLElement, query: string): Promise<string> {
  const input = page.querySelector("input") as HTMLInputElement;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setValue?.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return input.parentElement?.textContent ?? "";
}

describe("the Search block in apps", () => {
  const index: SearchFile = {
    version: 1,
    language: "en",
    documents: [
      { path: "/", title: "Welcome to my site", text: "Everything in one place. Build pages from blocks." },
      { path: "/about/", title: "About us", text: "We are a small team that grows apples." },
    ],
  };

  it("searches the site's index for apps as the website does, words in pages' text included", async () => {
    const page = await shown("/", withSearch(await starterApi(), index));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const found = await typed(page, "apples");
    expect(found).toContain("About us");
    expect(found).toContain("We are a small team that grows apples");
    // The same results the website's MiniSearch gives, from the same function.
    expect(
      siteSearch(index)
        .search("apples")
        .map((result) => result.title),
    ).toEqual(["About us"]);
    expect(await typed(page, "pears")).toContain("Nothing matches pears.");
  });

  it("indexes the site once, however many pages show the block", async () => {
    const fetcher = withSearch(await starterApi(), index, "en.fedcba9876543210.json");
    vi.mocked(siteSearch).mockClear();
    const first = await shown("/", fetcher);
    expect(await typed(first, "apples")).toContain("About us");
    act(() => root?.unmount());
    // Another page with the block, as each page an app opens has its header's.
    const next = await shown("/", fetcher);
    expect(await typed(next, "apples")).toContain("About us");
    expect(vi.mocked(siteSearch)).toHaveBeenCalledTimes(1);
  });

  it("finds pages by their titles where the site has no index for apps, as before", async () => {
    const page = await shown("/", withSearch(await starterApi()));
    expect(await typed(page, "about")).toContain("About us");
    // A word of a page's text, which only an index has.
    expect(await typed(page, "everything")).toContain("Nothing matches everything.");
  });
});

describe("the Form block in apps", () => {
  it("sends nothing until one of several choices that must be answered is chosen", async () => {
    const fetcher = await starterApi();
    const sent: string[] = [];
    const withForm = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const address = String(input);
      if (init?.method === "POST") {
        sent.push(String(init.body));
        return new Response("{}");
      }
      const response = await fetcher(input);
      if (address.endsWith("/api/manifest.json") || address.endsWith("/api/site.json")) {
        const settings = await response.json();
        const forms = { service: "formspree", address: "https://formspree.io/f/xyzabcde" };
        if (settings.settings) settings.settings.forms = forms;
        else settings.forms = forms;
        return new Response(JSON.stringify(settings));
      }
      if (!address.endsWith("/api/pages/index.json")) return response;
      const page = await response.json();
      const fields = [{ label: "Help with", type: "checkboxes", required: true, choices: "Set-up\nTidying", hint: "" }];
      const props = { id: "Form-1", ...blocks.Form.defaultProps, fields };
      page.data.content = [{ type: "Form", props }];
      return new Response(JSON.stringify(page));
    }) as typeof fetch;
    vi.stubGlobal("fetch", withForm);
    try {
      const page = await shown("/", withForm);
      expect(page.textContent).toContain("Choose at least one");
      const press = (text: string) =>
        act(async () => {
          const found = [...page.querySelectorAll<HTMLElement>('[role="checkbox"], [role="button"], button, a')];
          found.find((element) => element.textContent === text)?.click();
        });
      await press("Send");
      expect(sent).toEqual([]);
      await press("Tidying");
      await press("Send");
      expect(sent).toHaveLength(1);
      expect(new URLSearchParams(sent[0]).get("Help with: Tidying")).toBe("Yes");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("blocks' Style in apps", () => {
  const settings = { theme: { colors: { primary: "#1d4ed8" }, fonts: {}, radius: "0.5rem", darkMode: true } };

  it("reads classes as box and text styles, with the theme's colors and corners", () => {
    const theme = nativeTheme(settings as never, false);
    const style = classStyle("text-center text-primary bg-[#ff0000] p-[13px] -mt-4 rounded-xl text-lg", {
      settings: settings as never,
      theme,
      width: 400,
    });
    expect(style.text).toEqual({ textAlign: "center", color: "#1d4ed8", fontSize: 18, lineHeight: 28 });
    expect(style.view).toMatchObject({ backgroundColor: "#ff0000", paddingTop: 13, marginTop: -16, borderRadius: 12 });
  });

  it("applies breakpoints' classes on wide screens and dark ones where the site shows dark, saying nothing of the rest", () => {
    const warn = vi.spyOn(console, "warn");
    const className = "p-2 md:p-8 dark:bg-primary hover:bg-muted grid gf-own";
    const light = nativeTheme(settings as never, false);
    const dark = nativeTheme(settings as never, true);
    expect(classStyle(className, { settings: settings as never, theme: light, width: 400 }).view).toEqual({
      paddingTop: 8,
      paddingRight: 8,
      paddingBottom: 8,
      paddingLeft: 8,
    });
    const wide = classStyle(className, { settings: settings as never, theme: dark, width: 800 }).view;
    expect(wide).toMatchObject({ paddingTop: 32, backgroundColor: dark.colors.primary });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("gives a button its Style itself, rather than a box around it", async () => {
    const page = await shown("/", withClasses(await starterApi(), { "Button-primary": "bg-[#ff0000] rounded-[3px]" }));
    // happy-dom keeps colors as written.
    const red = [...page.querySelectorAll("*")].filter((element) =>
      /255, 0, 0|#ff0000/i.test(getComputedStyle(element).backgroundColor),
    );
    expect(red).toHaveLength(1);
    expect(red[0]?.getAttribute("role")).toBe("link");
  });

  it("gives a block's box and text the styles its classes say, with the theme's colors", async () => {
    const page = await shown(
      "/",
      withClasses(await starterApi(), {
        "Heading-hero": "text-center text-[18px] text-primary-foreground hover:text-primary",
        "Section-hero": "p-[13px] rounded-xl mt-8 grid",
      }),
    );
    const heading = [...page.querySelectorAll('[role="heading"]')].find(
      (element) => element.textContent === "Welcome to my site",
    ) as HTMLElement;
    const style = getComputedStyle(heading);
    expect(style.textAlign).toBe("center");
    expect(style.fontSize).toBe("18px");
    const box = [...page.querySelectorAll("div")].find((element) => getComputedStyle(element).padding === "13px");
    expect(box, "the Section's box").toBeDefined();
    expect(box?.textContent).toContain("Welcome to my site");
    expect(getComputedStyle(box as HTMLElement).marginTop).toBe("32px");
  });
});

describe("highlightedCode", () => {
  it("reads Shiki's colors as lines of colored text, decoding what it escaped", () => {
    const html =
      '<pre class="shiki" style="background-color:#fff;--shiki-dark-bg:#24292e;color:#24292e;--shiki-dark:#e1e4e8" tabindex="0"><code>' +
      '<span class="line"><span style="color:#D73A49;--shiki-dark:#F97583">if</span><span style="color:#24292E"> (a &lt; b) {}</span></span>\n' +
      '<span class="line"><span style="color:#6A737D">// &quot;done&quot; &#x26; &#39;ok&#39;</span></span></code></pre>';
    expect(highlightedCode(html)).toEqual({
      lines: [
        [
          { text: "if", color: "#D73A49", darkColor: "#F97583" },
          { text: " (a < b) {}", color: "#24292E" },
        ],
        [{ text: "// \"done\" & 'ok'", color: "#6A737D" }],
      ],
      background: "#fff",
      darkBackground: "#24292e",
      color: "#24292e",
      darkColor: "#e1e4e8",
    });
  });

  it("leaves out the page's own colors, which apps can't read, and HTML that isn't Shiki's", () => {
    expect(
      highlightedCode('<pre style="background-color:var(--muted)"><code><span class="line">x</span></code></pre>'),
    ).toEqual({ lines: [[{ text: "x" }]] });
    expect(highlightedCode("<p>Hello</p>")).toBeUndefined();
    expect(highlightedCode(undefined)).toBeUndefined();
    // A reference to no character is read as browsers read it, never thrown on.
    expect(
      highlightedCode('<pre class="shiki"><code><span class="line">&#x110000;&#99999999999;&#0;</span></code></pre>'),
    ).toEqual({ lines: [[{ text: "\ufffd\ufffd\ufffd" }]] });
  });
});
