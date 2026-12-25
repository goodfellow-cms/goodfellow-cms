import { type HTMLElement, type HTMLInputElement, type HTMLSelectElement, Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import {
  ANNOUNCEMENT_ATTRIBUTE,
  ANNOUNCEMENT_CLOSE_ATTRIBUTE,
  ANNOUNCEMENT_STORAGE_KEY,
  AUTOPLAY_ATTRIBUTE,
  announcementHideScript,
  announcementScript,
  autoplayScript,
  BLOCK_SCRIPTS,
  blockScriptsFor,
  COPY_ATTRIBUTE,
  copyScript,
  DARK_MODE_ATTRIBUTE,
  darkModeScript,
  LIGHTBOX_ATTRIBUTE,
  LIGHTBOX_DIALOG_ATTRIBUTE,
  LIGHTBOX_ITEM_ATTRIBUTE,
  lightboxScript,
  menuScript,
  ONE_OF_ATTRIBUTE,
  oneOfScript,
  SEARCH_BOX_ATTRIBUTE,
  SUBMENU_ATTRIBUTE,
  SUBMENU_BUTTON_ATTRIBUTE,
  searchScript,
} from "./block-scripts.js";
import { COLOR_SCHEME_ATTRIBUTE, COLOR_SCHEME_STORAGE_KEY } from "./color-scheme.js";

let window: Window | undefined;
afterEach(async () => {
  await window?.happyDOM.close();
  window = undefined;
});

/** A page with `body`, and `scripts` run in it, as a built page runs them at the end of its body. */
function open(body: string, scripts: string[]) {
  window = new Window({
    url: "https://example.org/",
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
    },
  });
  window.document.write(`<!DOCTYPE html><html><head></head><body>${body}</body></html>`);
  for (const script of scripts) window.eval(script);
  const document = window.document;
  const find = <T = HTMLElement>(selector: string) => document.querySelector(selector) as unknown as T;
  return { window, document, find };
}

const tick = () => new Promise((done) => setTimeout(done, 0));
/** Long enough for what a script says a moment after a click. */
const settle = () => new Promise((done) => setTimeout(done, 150));

describe("the built-in blocks' scripts", () => {
  it("are added only to pages with their blocks, each once", () => {
    expect(blockScriptsFor("<main><p>Nothing to run</p></main>")).toEqual([]);
    expect(blockScriptsFor(`<button ${COPY_ATTRIBUTE}="">Copy</button>`)).toEqual([copyScript()]);
    expect(
      blockScriptsFor(`<button ${DARK_MODE_ATTRIBUTE}="switch"></button><search ${SEARCH_BOX_ATTRIBUTE}=""></search>`),
    ).toEqual([darkModeScript(), searchScript()]);
    // Text about an attribute, as in the docs, isn't one.
    expect(blockScriptsFor(`<code>${COPY_ATTRIBUTE}</code>`)).toEqual([]);
  });

  it("are scripts browsers can run, with no `</script>` to end them early", () => {
    for (const { script } of [...BLOCK_SCRIPTS, { script: announcementHideScript }]) {
      expect(() => new Function(script())).not.toThrow();
      expect(script()).not.toMatch(/<\/script/i);
    }
  });

  it("copy a code block's text, and show they did for a moment", async () => {
    const { window, find } = open(
      `<figure><div><pre><code><span>npm create</span>\n<span>goodfellow</span></code></pre></div><button type="button" ${COPY_ATTRIBUTE}="" data-gf-copied-label="Copied"><svg></svg></button><span aria-live="polite" data-gf-copy-status=""></span></figure>`,
      [copyScript(), copyScript()],
    );
    let copied: string[] = [];
    Object.defineProperty(window.navigator, "clipboard", {
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    find("button").click();
    await tick();
    // Once, though the page ran the script twice.
    expect(copied).toEqual(["npm create\ngoodfellow"]);
    expect(find("button").hasAttribute("data-gf-copied")).toBe(true);
    // And screen readers hear it, a moment later.
    const status = find("[data-gf-copy-status]");
    const said: string[] = [];
    new window.MutationObserver(() => said.push(status.textContent ?? "")).observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    await settle();
    expect(status.textContent).toBe("Copied");
    copied = [];
    find("svg").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await tick();
    expect(copied).toEqual(["npm create\ngoodfellow"]);
    // A second copy empties it first, since live regions read only what changes.
    await settle();
    expect(said.slice(-2)).toEqual(["", "Copied"]);
  });

  it("make the Dark mode switch work, keeping the choice for other pages", () => {
    const { window, document, find } = open(
      `<button type="button" role="switch" aria-checked="false" disabled ${DARK_MODE_ATTRIBUTE}="switch"></button>
<select disabled ${DARK_MODE_ATTRIBUTE}="menu"><option value="light">Light</option><option value="dark">Dark</option><option value="system" selected>Follow</option></select>`,
      [darkModeScript()],
    );
    const toggle = find("button");
    const menu = find<HTMLSelectElement>("select");
    // Working once the script runs, and ready for a menu to show.
    expect(toggle.hasAttribute("disabled")).toBe(false);
    expect(menu.disabled).toBe(false);
    expect(menu.hasAttribute("data-gf-ready")).toBe(true);

    toggle.click();
    expect(document.documentElement.getAttribute(COLOR_SCHEME_ATTRIBUTE)).toBe("dark");
    expect(window.localStorage.getItem(COLOR_SCHEME_STORAGE_KEY)).toBe("dark");
  });

  it("show what's chosen elsewhere on every switch, and follow the computer again from the menu", async () => {
    const { window, document, find } = open(
      `<button type="button" role="switch" aria-checked="false" disabled ${DARK_MODE_ATTRIBUTE}="switch"></button>
<select disabled ${DARK_MODE_ATTRIBUTE}="menu"><option value="light">Light</option><option value="dark">Dark</option><option value="system" selected>Follow</option></select>`,
      [darkModeScript()],
    );
    document.documentElement.setAttribute(COLOR_SCHEME_ATTRIBUTE, "dark");
    await tick();
    expect(find("button").getAttribute("aria-checked")).toBe("true");
    expect(find<HTMLSelectElement>("select").value).toBe("dark");

    const menu = find<HTMLSelectElement>("select");
    menu.value = "system";
    menu.dispatchEvent(new window.Event("change", { bubbles: true }));
    expect(document.documentElement.hasAttribute(COLOR_SCHEME_ATTRIBUTE)).toBe(false);
    expect(window.localStorage.getItem(COLOR_SCHEME_STORAGE_KEY)).toBeNull();

    // A switch a navigation adds shows what's shown too.
    document.documentElement.setAttribute(COLOR_SCHEME_ATTRIBUTE, "dark");
    document.body.insertAdjacentHTML(
      "beforeend",
      `<button id="later" type="button" role="switch" aria-checked="false" disabled ${DARK_MODE_ATTRIBUTE}="switch"></button>`,
    );
    await tick();
    expect(find("#later").getAttribute("aria-checked")).toBe("true");
  });

  it("show the Search box's results only while it's in use, saying so where search isn't available", async () => {
    const { window, document, find } = open(
      `<search ${SEARCH_BOX_ATTRIBUTE}="" data-gf-base="/" data-gf-no-results="Nothing matches “{query}”." data-gf-unavailable="Search works on the published site." data-gf-found="Pages found: {count}">
<input type="search"><p aria-live="polite" data-gf-search-status=""></p><div hidden data-gf-search-results=""><p hidden data-gf-search-message=""></p><ul data-gf-search-list=""></ul></div></search>`,
      [searchScript()],
    );
    const input = find<HTMLInputElement>("input");
    const results = find("[data-gf-search-results]");
    input.value = "pagefind";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(results.hidden).toBe(false);
    // The site isn't built here, so Pagefind can't load.
    await expect.poll(() => find("[data-gf-search-message]").textContent).toBe("Search works on the published site.");

    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    expect(results.hidden).toBe(true);
    input.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    expect(results.hidden).toBe(false);
    document.body.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    expect(results.hidden).toBe(true);
    // Tabbing on past them closes them too, so they don't cover what has focus.
    input.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    expect(results.hidden).toBe(false);
    document.body.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    expect(results.hidden).toBe(true);

    // A new search clears the last count, so the same count is said again once it's found.
    const status = find("[data-gf-search-status]");
    status.textContent = "Pages found: 3";
    input.value = "pagefinder";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(status.textContent).toBe("");

    input.value = "  ";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(results.hidden).toBe(true);
    expect(find("[data-gf-search-status]").textContent).toBe("");
  });

  it("announces repeated search counts in a later task and ignores superseded counts", async () => {
    const { window, find } = open(
      `<search ${SEARCH_BOX_ATTRIBUTE}="" data-gf-base="/" data-gf-no-results="Nothing matches “{query}”." data-gf-unavailable="Unavailable" data-gf-found="Pages found: {count}">
<input type="search"><p aria-live="polite" data-gf-search-status=""></p><div hidden data-gf-search-results=""><p hidden data-gf-search-message=""></p><ul data-gf-search-list=""></ul></div></search>`,
      [],
    );
    const engine = {
      options: () => Promise.resolve(),
      destroy: () => Promise.resolve(),
      debouncedSearch: (q: string) =>
        Promise.resolve({
          results: [{ data: () => Promise.resolve({ url: `/${q}`, meta: { title: q }, excerpt: q }) }],
        }),
    };
    (window as unknown as { __gfImport: () => Promise<typeof engine> }).__gfImport = () => Promise.resolve(engine);
    window.eval(searchScript().replaceAll("import(", "window.__gfImport("));
    const input = find<HTMLInputElement>("input");
    const status = find("[data-gf-search-status]");
    const seen: string[] = [];
    new window.MutationObserver(() => seen.push(status.textContent ?? "")).observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    input.value = "alpha";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await expect.poll(() => status.textContent).toBe("Pages found: 1");

    // Second search returns the same count from a cached promise: clearing must survive until a later task.
    input.value = "beta";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(status.textContent).toBe("");
    for (let i = 0; i < 10 && find("[data-gf-search-list]").textContent !== "betabeta"; i++) {
      await Promise.resolve();
    }
    expect(find("[data-gf-search-list]").textContent).toBe("betabeta");
    expect(status.textContent).toBe("");
    await expect.poll(() => status.textContent).toBe("Pages found: 1");
    expect(seen).toEqual(["Pages found: 1", "", "Pages found: 1"]);

    // Clearing the input before the deferred count runs prevents stale text from being written.
    input.value = "gamma";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    for (let i = 0; i < 10 && find("[data-gf-search-list]").textContent !== "gammagamma"; i++) {
      await Promise.resolve();
    }
    expect(find("[data-gf-search-list]").textContent).toBe("gammagamma");
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await tick();
    await tick();
    expect(status.textContent).toBe("");
  });

  it("says how many pages a search found, though it shows the first few", async () => {
    const { window, document, find } = open(
      `<search ${SEARCH_BOX_ATTRIBUTE}="" data-gf-base="/" data-gf-no-results="" data-gf-unavailable="" data-gf-found="Pages found: {count}">
<input type="search"><p aria-live="polite" data-gf-search-status=""></p><div hidden data-gf-search-results=""><p hidden data-gf-search-message=""></p><ul data-gf-search-list=""></ul></div></search>`,
      [],
    );
    const result = { data: () => Promise.resolve({ url: "/a", meta: { title: "A" }, excerpt: "a" }) };
    const engine = {
      options: () => Promise.resolve(),
      debouncedSearch: () => Promise.resolve({ results: Array.from({ length: 30 }, () => result) }),
    };
    (window as unknown as { __gfImport: () => Promise<typeof engine> }).__gfImport = () => Promise.resolve(engine);
    window.eval(searchScript().replaceAll("import(", "window.__gfImport("));
    const input = find<HTMLInputElement>("input");
    input.value = "mass";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await expect.poll(() => find("[data-gf-search-status]").textContent).toBe("Pages found: 30");
    expect(document.querySelectorAll("[data-gf-search-list] li")).toHaveLength(8);
  });

  describe("open a menu's submenus with the arrow beside their link", () => {
    const item = (name: string, inside = "") =>
      `<li id="${name}"><a href="#${name}">${name}</a>${inside && `<button aria-expanded="false" ${SUBMENU_BUTTON_ATTRIBUTE}=""></button><ul ${SUBMENU_ATTRIBUTE}="">${inside}</ul>`}</li>`;
    const start = () => {
      const page = open(
        `<nav><ul>${item("about", item("staff", item("pastor")) + item("history"))}${item("news", item("archive"))}</ul></nav><input>`,
        [menuScript(), menuScript()],
      );
      const arrow = (name: string) => page.find(`#${name} > button`);
      const opened = () =>
        [...page.document.querySelectorAll("[aria-expanded=true]")].map((button) => button.parentElement?.id);
      const press = (key: string) =>
        page.document.dispatchEvent(new page.window.KeyboardEvent("keydown", { key, bubbles: true }));
      return { ...page, arrow, opened, press };
    };

    it("and close them again, or as another opens", () => {
      const { document, arrow, opened } = start();
      // For the styles, which open submenus on focus only where this hasn't run.
      expect(document.documentElement.hasAttribute("data-gf-menus")).toBe(true);
      arrow("about").click();
      arrow("staff").click();
      expect(opened()).toEqual(["about", "staff"]);
      arrow("staff").click();
      expect(opened()).toEqual(["about"]);
      arrow("news").click();
      expect(opened()).toEqual(["news"]);
      document.body.click();
      expect(opened()).toEqual([]);
    });

    it("until focus goes elsewhere, or a link in them is followed", () => {
      const { find, arrow, opened } = start();
      arrow("about").click();
      find("#history > a").focus();
      expect(opened()).toEqual(["about"]);
      find("input").focus();
      expect(opened()).toEqual([]);
      arrow("about").click();
      find("#history > a").click();
      expect(opened()).toEqual([]);
    });

    it("closing one level on Escape, with focus back on its arrow", () => {
      const { document, find, arrow, opened, press } = start();
      arrow("about").click();
      arrow("staff").click();
      find("#pastor > a").focus();
      press("Escape");
      expect(opened()).toEqual(["about"]);
      expect(document.activeElement).toBe(arrow("staff"));
      press("Escape");
      expect(opened()).toEqual([]);
      expect(document.activeElement).toBe(arrow("about"));
    });

    it("hiding on Escape one that's open only for the pointer, until it leaves", () => {
      const { window, document, find, press } = start();
      const about = find("#about");
      const all = document.querySelectorAll.bind(document);
      document.querySelectorAll = ((selector: string) =>
        selector === "li:hover" ? [about] : all(selector)) as typeof document.querySelectorAll;
      press("Escape");
      expect(about.hasAttribute("data-gf-dismissed")).toBe(true);
      const leave = (to: unknown) =>
        find("#about > a").dispatchEvent(
          new window.PointerEvent("pointerout", { bubbles: true, relatedTarget: to } as never),
        );
      leave(find("#history"));
      expect(about.hasAttribute("data-gf-dismissed")).toBe(true);
      leave(find("#news"));
      expect(about.hasAttribute("data-gf-dismissed")).toBe(false);
    });

    it("moved to fit where they'd go past the screen's edge", () => {
      const { document, find, arrow } = start();
      const list = find("#news > ul");
      Object.defineProperty(document.documentElement, "clientWidth", { value: 360 });
      const place = (left: number, right: number) => {
        list.getBoundingClientRect = () => ({ left, right, width: right - left }) as never;
        arrow("news").click();
        const { translate } = list.style as unknown as { translate: string };
        arrow("news").click();
        return translate;
      };
      expect(place(250, 442)).toBe("-90px");
      expect(place(20, 212)).toBe("");
      expect(place(-50, 142)).toBe("58px");
      // One wider than the screen starts at its left edge.
      expect(place(20, 500)).toBe("-12px");
      // One that takes no space, as a closed one can, stays.
      expect(place(0, 0)).toBe("");
    });

    it("moved to fit where the pointer opens them too, and again as the screen changes size", () => {
      const { window, document, find, arrow } = start();
      const list = find("#news > ul");
      const translate = () => (list.style as unknown as { translate: string }).translate;
      list.getBoundingClientRect = () => ({ left: 250, right: 442, width: 192 }) as never;
      let width = 360;
      Object.defineProperty(document.documentElement, "clientWidth", { get: () => width });
      find("#news > a").dispatchEvent(new window.PointerEvent("pointerover", { bubbles: true }) as never);
      expect(translate()).toBe("-90px");
      arrow("news").click();
      width = 800;
      window.dispatchEvent(new window.Event("resize"));
      expect(translate()).toBe("");
    });

    it("closing one under the pointer with its arrow, until the pointer comes back", () => {
      const { window, find, arrow } = start();
      const about = find("#about");
      arrow("about").click();
      expect(about.hasAttribute("data-gf-dismissed")).toBe(false);
      arrow("about").click();
      expect(about.hasAttribute("data-gf-dismissed")).toBe(true);
      find("#about > a").dispatchEvent(new window.PointerEvent("pointerover", { bubbles: true }) as never);
      expect(about.hasAttribute("data-gf-dismissed")).toBe(false);
    });

    it("and keep one that focus is in, however it was opened, until Escape", () => {
      const { document, find, opened, press } = start();
      find("#pastor > a").focus();
      expect(opened()).toEqual(["about", "staff"]);
      press("Escape");
      expect(opened()).toEqual(["about"]);
      expect(document.activeElement).toBe(find("#staff > button"));
      find("input").focus();
      expect(opened()).toEqual([]);
    });

    it("but not on an Escape that's for a dialog", () => {
      const { document, arrow, opened, press } = start();
      arrow("about").click();
      const dialog = document.createElement("dialog");
      dialog.innerHTML = "<button>Close</button>";
      document.body.append(dialog);
      // As a dialog's opening moves focus, without a click elsewhere that would close the submenu.
      Object.defineProperty(document, "activeElement", { value: dialog.firstChild });
      press("Escape");
      expect(opened()).toEqual(["about"]);
    });
  });

  it("swipe between a Gallery's larger pictures, leaving scrolling and zooming to the browser", async () => {
    const item = (name: string) =>
      `<li><figure><a href="/${name}.jpg" ${LIGHTBOX_ITEM_ATTRIBUTE}=""><img src="/${name}.jpg" alt="${name}"></a></figure></li>`;
    const { window, document, find } = open(
      `<figure ${LIGHTBOX_ATTRIBUTE}=""><ul>${item("a")}${item("b")}${item("c")}</ul>
      <dialog ${LIGHTBOX_DIALOG_ATTRIBUTE}=""><figure><img alt="" data-gf-lightbox-image=""></figure></dialog></figure>`,
      [],
    );
    const viewport = Object.assign(new window.EventTarget(), { scale: 1 });
    Object.defineProperty(window, "visualViewport", { value: viewport });
    window.eval(lightboxScript());
    const dialog = find<HTMLElement & { open: boolean }>("dialog");
    const image = find<HTMLElement & { alt: string }>("[data-gf-lightbox-image]");
    const pointer = (type: string, clientX: number, clientY: number, more = {}) =>
      image.dispatchEvent(
        new window.PointerEvent(type, { bubbles: true, isPrimary: true, clientX, clientY, ...more } as never),
      );
    const swipe = (x: number, y = 0, more = {}) => {
      pointer("pointerdown", 200, 200, more);
      pointer("pointerup", 200 + x, 200 + y, more);
      return image.alt;
    };
    find(`[${LIGHTBOX_ITEM_ATTRIBUTE}]`).click();
    expect(swipe(-100)).toBe("b");
    // The click a swipe ends in, on what's outside the picture by then, doesn't close it.
    dialog.click();
    expect(dialog.open).toBe(true);
    expect(swipe(100)).toBe("a");
    expect(swipe(-20)).toBe("a");
    expect(swipe(-60, 200)).toBe("a");
    expect(swipe(-100, 0, { isPrimary: false })).toBe("a");
    pointer("pointerdown", 200, 200);
    pointer("pointercancel", 200, 200);
    pointer("pointerup", 50, 200);
    expect(image.alt).toBe("a");
    // Zoomed in, a finger moves around the picture, sideways too, until it's zoomed out again.
    const zoom = (scale: number) => {
      viewport.scale = scale;
      viewport.dispatchEvent(new window.Event("resize"));
    };
    zoom(1);
    expect(dialog.style.touchAction).toBe("");
    zoom(2);
    expect(dialog.style.touchAction).toBe("auto");
    expect(swipe(-100)).toBe("a");
    zoom(1);
    expect(dialog.style.touchAction).toBe("");
    await settle();
    dialog.click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(find(`[${LIGHTBOX_ITEM_ATTRIBUTE}]`));
    // On a page that was zoomed in already.
    viewport.scale = 2;
    find(`[${LIGHTBOX_ITEM_ATTRIBUTE}]`).click();
    expect(dialog.style.touchAction).toBe("auto");
  });

  it("open a Gallery's pictures larger, move between them, and give the focus back when closed", () => {
    const item = (src: string, alt: string, caption?: string) =>
      `<li><figure><a href="${src}" ${LIGHTBOX_ITEM_ATTRIBUTE}=""><img src="${src}" alt="${alt}"></a>${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure></li>`;
    const { window, document, find } = open(
      `<figure ${LIGHTBOX_ATTRIBUTE}=""><ul>${item("/media/a.jpg", "The church", "Our church")}${item("/media/b.jpg", "The hall")}</ul>
      <dialog ${LIGHTBOX_DIALOG_ATTRIBUTE}=""><button data-gf-lightbox-previous="">Previous</button><figure><img alt="" aria-hidden="true" data-gf-lightbox-image=""><figcaption data-gf-lightbox-caption=""></figcaption></figure><button data-gf-lightbox-next="">Next</button><button data-gf-lightbox-close="">Close</button></dialog></figure>`,
      [lightboxScript(), lightboxScript()],
    );
    const links = document.querySelectorAll(`[${LIGHTBOX_ITEM_ATTRIBUTE}]`) as unknown as HTMLElement[];
    const dialog = find<HTMLElement & { open: boolean }>("dialog");
    const image = find<HTMLElement & { src: string; alt: string }>("[data-gf-lightbox-image]");
    const caption = find("[data-gf-lightbox-caption]");
    links[0]?.click();
    expect(dialog.open).toBe(true);
    expect(image.src).toBe("https://example.org/media/a.jpg");
    expect(image.alt).toBe("The church");
    expect(image.hasAttribute("aria-hidden")).toBe(false);
    expect(caption.textContent).toBe("Our church");
    expect(dialog.getAttribute("aria-label")).toBe("The church");
    find("[data-gf-lightbox-next]").click();
    expect(image.alt).toBe("The hall");
    expect(caption.hidden).toBe(true);
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(image.alt).toBe("The church");
    find("[data-gf-lightbox-close]").click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(links[0]);
    // A click with a key held, to open the file elsewhere, is the browser's.
    links[1]?.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(dialog.open).toBe(false);
  });

  it("hold videos that play on their own for visitors who ask for less motion, until they play them", () => {
    const clip = `<video ${AUTOPLAY_ATTRIBUTE}="" autoplay></video>`;
    for (const reduce of [true, false]) {
      const { window, document } = open(`${clip}<video id="other" autoplay></video>`, []);
      window.matchMedia = (() => ({ matches: reduce })) as unknown as typeof window.matchMedia;
      const paused: unknown[] = [];
      window.HTMLMediaElement.prototype.pause = function pause() {
        paused.push(this);
      };
      window.eval(autoplayScript());
      window.eval(autoplayScript());
      // One that a navigation adds after the page loaded.
      document.body.insertAdjacentHTML("beforeend", clip);
      const videos = [...document.querySelectorAll("video")];
      videos[2]?.dispatchEvent(new window.Event("loadstart"));
      expect(videos.map((video) => video.autoplay)).toEqual([!reduce, true, !reduce]);
      expect(paused).toEqual(reduce ? [videos[0], videos[2]] : []);
      // Once a visitor plays one, it's theirs.
      videos[0]?.dispatchEvent(new window.Event("loadstart"));
      expect(paused).toHaveLength(reduce ? 2 : 0);
    }
  });

  it("stop a Form whose question needs one of several boxes ticked while none is, and let it go once one is", () => {
    const question = (name: string, words: string) =>
      `<fieldset ${ONE_OF_ATTRIBUTE}="${words}"><input type="checkbox" name="${name}-a"><input type="checkbox" name="${name}-b"></fieldset>`;
    const { find } = open(
      `<form>${question("help", "Choose at least one")}${question("days", "")}<button type="submit"><b>Send</b></button></form>`,
      [oneOfScript()],
    );
    const box = (name: string) => find<HTMLInputElement>(`[name="${name}"]`);
    // Nothing is wrong until it's sent.
    expect(box("help-a").required).toBe(false);
    find("b").click();
    expect(box("help-a").required).toBe(true);
    expect(box("help-a").validationMessage).toBe("Choose at least one");
    expect(box("help-a").checkValidity()).toBe(false);
    // The rest of the choices are never each required.
    expect(box("help-b").required).toBe(false);
    // Without words of its own, the browser says it.
    expect(box("days-a").required).toBe(true);
    expect(box("days-a").validity.customError).toBe(false);
    box("help-b").click();
    expect(box("help-a").required).toBe(false);
    expect(box("help-a").checkValidity()).toBe(true);
    box("help-b").click();
    expect(box("help-a").checkValidity()).toBe(false);
  });

  it("close an Announcement bar and keep it closed on the next page, until its message changes", async () => {
    const bar = (hash: string) =>
      `<section ${ANNOUNCEMENT_ATTRIBUTE}="${hash}"><p>News</p><button ${ANNOUNCEMENT_CLOSE_ATTRIBUTE}="">×</button></section>`;
    const first = open(bar("abc123"), [announcementScript()]);
    first.find(`[${ANNOUNCEMENT_CLOSE_ATTRIBUTE}]`).click();
    expect(first.find(`[${ANNOUNCEMENT_ATTRIBUTE}]`).hidden).toBe(true);
    expect(JSON.parse(first.window.localStorage.getItem(ANNOUNCEMENT_STORAGE_KEY) ?? "")).toEqual(["abc123"]);

    await first.window.happyDOM.close();
    const next = open("", []);
    // Only hashes are read back, so the page's storage can't add anything else to the page.
    next.window.localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, JSON.stringify(["abc123", "x}body{display:none"]));
    next.window.eval(announcementHideScript());
    const style = next.document.head.querySelector("style");
    expect(style?.textContent).toBe(`[${ANNOUNCEMENT_ATTRIBUTE}='abc123']{display:none!important}`);
  });
});
