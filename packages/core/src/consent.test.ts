import { type HTMLElement, type HTMLInputElement, Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { CONSENT_STORAGE_KEY, consentScript, consentSource } from "./consent.js";
import {
  endsHeldTemplate,
  type HeadElement,
  headElementHtml,
  isHeldHeadElement,
  parseHeadCode,
} from "./content/code.js";
import { localizedSettings } from "./content/languages.js";
import { consentKinds, heldCode, siteSettingsSchema } from "./content/schemas.js";

const PAGE = `<!DOCTYPE html><html><head>

<template data-gf-consent-code="head"><script>window.headRan = (window.headRan || 0) + 1</script></template>
</head><body>
<div id="gf-consent">An element of rich text's own, with the notice's id</div>
<div class="player"><iframe title="Video" data-gf-consent-src="https://www.youtube-nocookie.com/embed/abc"></iframe>
<div data-gf-consent-placeholder=""><button type="button" data-gf-consent-accept="">Show it</button></div></div>
<script data-gf-consent-src="https://web3forms.com/client/script.js"></script>
<a href="#consent">Privacy choices</a>
<div id="gf-consent" data-gf-consent-notice="" hidden><button type="button" data-gf-consent-decline="">No</button><button type="button" data-gf-consent-accept="">Allow</button></div>
<template data-gf-consent-code="body"><p id="widget">Widget</p><script>window.bodyRan = (window.bodyRan || 0) + 1</script></template>
</body></html>`;

let window: Window | undefined;
afterEach(async () => {
  await window?.happyDOM.close();
  window = undefined;
});

/** A visitor's answer as the consent script keeps it: yes or no to other sites' content, given `daysAgo`. */
function answer(yes: boolean | string[], options: { asked?: string[]; daysAgo?: number } = {}): string {
  const allowed = yes === true ? ["content"] : yes === false ? [] : yes;
  const at = Date.now() - (options.daysAgo ?? 0) * 86_400_000;
  return JSON.stringify({ yes: allowed, asked: options.asked ?? ["content"], at });
}

/** A page of a site that asks, with the consent script run in it, and the visitor's earlier answer if any. */
function open(stored?: string, html = PAGE) {
  window = new Window({
    url: "https://example.org/",
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableIframePageLoading: true,
      disableJavaScriptFileLoading: true,
    },
  });
  if (stored) window.localStorage.setItem(CONSENT_STORAGE_KEY, stored);
  window.document.write(html);
  window.eval(consentScript());
  const page = window as unknown as Window & { headRan?: number; bodyRan?: number };
  const document = window.document;
  const notice = () => document.querySelector("[data-gf-consent-notice]") as unknown as HTMLElement;
  const click = (selector: string) => (document.querySelector(selector) as unknown as HTMLElement).click();
  return { page, document, notice, click };
}

describe("the consent script", () => {
  it("asks first, and loads nothing from other sites until the visitor agrees", () => {
    const { page, document, notice, click } = open();
    // It finds the notice, whatever else has its id.
    expect(notice().hidden).toBe(false);
    expect(document.querySelector("iframe")?.getAttribute("src")).toBeNull();
    expect(page.headRan).toBeUndefined();
    expect(page.bodyRan).toBeUndefined();

    click("[data-gf-consent-notice] [data-gf-consent-accept]");
    expect(notice().hidden).toBe(true);
    expect(JSON.parse(window?.localStorage.getItem(CONSENT_STORAGE_KEY) ?? "{}")).toMatchObject({
      yes: ["content"],
      asked: ["content"],
    });
    expect(document.querySelector("iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/abc");
    expect((document.querySelector("[data-gf-consent-placeholder]") as unknown as HTMLElement).hidden).toBe(true);
    expect(document.head.querySelector('script[src="https://web3forms.com/client/script.js"]')).not.toBeNull();
    // The site's code runs once each, the body's after its template.
    expect(page.headRan).toBe(1);
    expect(page.bodyRan).toBe(1);
    expect(
      document.querySelector("template[data-gf-consent-code=body] + [data-goodfellow-code] #widget"),
    ).not.toBeNull();
  });

  it("leaves the page's elements where they were, so Next.js's React keeps them", () => {
    const { document } = open();
    const shape = () =>
      [...document.body.querySelectorAll("*")]
        .filter((element) => !element.closest("[data-goodfellow-code]"))
        .map((element) => element.tagName)
        .join(" ");
    const before = shape();
    const body = document.body.innerHTML.length;
    (document.querySelector("[data-gf-consent-notice] [data-gf-consent-accept]") as unknown as HTMLElement).click();
    expect(shape()).toBe(before);
    expect(document.body.innerHTML.length).toBeGreaterThan(body);
  });

  it("adds what was held back once, however often the page changes", async () => {
    const { page, document } = open(answer(true));
    document.body.appendChild(document.createElement("p"));
    document.body.appendChild(document.createElement("p"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(page.headRan).toBe(1);
    expect(page.bodyRan).toBe(1);
    expect(document.querySelectorAll("[data-goodfellow-code]")).toHaveLength(1);
    expect(document.head.querySelectorAll('script[src="https://web3forms.com/client/script.js"]')).toHaveLength(1);
  });

  it("remembers the answer, and opens the notice again from a link to #consent", () => {
    const declined = open(answer(false));
    expect(declined.notice().hidden).toBe(true);
    expect(declined.document.querySelector("iframe")?.getAttribute("src")).toBeNull();
    declined.click('a[href="#consent"]');
    expect(declined.notice().hidden).toBe(false);
    // Opened from a link, the keyboard goes to it.
    expect(declined.document.activeElement).toBe(declined.notice().querySelector("button"));
  });

  it("loads everything at once for a visitor who agreed before", () => {
    const { page, document, notice } = open(answer(true));
    expect(notice().hidden).toBe(true);
    expect(document.querySelector("iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/abc");
    expect(page.bodyRan).toBe(1);
  });

  it("agrees from a held-back player's own button too", () => {
    const { document, click } = open();
    click(".player [data-gf-consent-accept]");
    expect(document.querySelector("iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/abc");
  });

  it("asks again once the answer is older than the notice's days, and when it's in an earlier release's form", () => {
    const expired = open(
      answer(true, { daysAgo: 31 }),
      PAGE.replace('data-gf-consent-notice=""', 'data-gf-consent-notice="" data-gf-consent-days="30"'),
    );
    expect(expired.notice().hidden).toBe(false);
    expect(expired.document.querySelector("iframe")?.getAttribute("src")).toBeNull();
    // Within the days, the answer stands.
    const recent = open(
      answer(true, { daysAgo: 29 }),
      PAGE.replace('data-gf-consent-notice=""', 'data-gf-consent-notice="" data-gf-consent-days="30"'),
    );
    expect(recent.notice().hidden).toBe(true);
    // 180 days where the notice doesn't say.
    expect(open(answer(true, { daysAgo: 181 })).notice().hidden).toBe(false);
    expect(open(answer(true, { daysAgo: 179 })).notice().hidden).toBe(true);
    const legacy = open("yes");
    expect(legacy.notice().hidden).toBe(false);
    expect(legacy.page.bodyRan).toBeUndefined();
  });
});

/** A site whose code at the end of the page is statistics, which visitors allow on their own. */
const KINDS_PAGE = `<!DOCTYPE html><html><head></head><body>
<div class="player"><iframe title="Video" data-gf-consent-src="https://www.youtube-nocookie.com/embed/abc"></iframe>
<div data-gf-consent-placeholder=""><button type="button" data-gf-consent-accept="content">Show it</button></div></div>
<div data-gf-consent-notice="" data-gf-consent-kinds="content statistics" hidden>
<fieldset data-gf-consent-choices="" hidden><label><input type="checkbox" data-gf-consent-kind="content">Content</label><label><input type="checkbox" data-gf-consent-kind="statistics">Statistics</label></fieldset>
<button type="button" data-gf-consent-decline="">No</button><button type="button" data-gf-consent-choose="">Choose</button><button type="button" data-gf-consent-save="" hidden>Save</button><button type="button" data-gf-consent-accept="">Allow</button></div>
<template data-gf-consent-code="body" data-gf-consent-kind="statistics"><script>window.bodyRan = (window.bodyRan || 0) + 1</script></template>
</body></html>`;

describe("the consent script's kinds", () => {
  it("loads only the kinds a visitor chooses", () => {
    const { page, document, notice, click } = open(undefined, KINDS_PAGE);
    expect(notice().hidden).toBe(false);
    click("[data-gf-consent-choose]");
    const choices = document.querySelector("[data-gf-consent-choices]") as unknown as HTMLElement;
    expect(choices.hidden).toBe(false);
    expect((document.querySelector("[data-gf-consent-save]") as unknown as HTMLElement).hidden).toBe(false);
    expect((document.querySelector("[data-gf-consent-choose]") as unknown as HTMLElement).hidden).toBe(true);
    // The keyboard goes to the first choice.
    expect(document.activeElement).toBe(document.querySelector('input[data-gf-consent-kind="content"]'));
    (document.querySelector('input[data-gf-consent-kind="statistics"]') as unknown as HTMLInputElement).checked = true;
    click("[data-gf-consent-save]");
    expect(notice().hidden).toBe(true);
    expect(page.bodyRan).toBe(1);
    expect(document.querySelector("iframe")?.getAttribute("src")).toBeNull();
    expect(JSON.parse(window?.localStorage.getItem(CONSENT_STORAGE_KEY) ?? "{}")).toMatchObject({
      yes: ["statistics"],
      asked: ["content", "statistics"],
    });

    // A player's own button allows other sites' content and keeps the rest of the answer.
    click(".player [data-gf-consent-accept]");
    expect(document.querySelector("iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/abc");
    expect(JSON.parse(window?.localStorage.getItem(CONSENT_STORAGE_KEY) ?? "{}").yes).toEqual([
      "statistics",
      "content",
    ]);
    expect(page.bodyRan).toBe(1);
  });

  it("allows every kind from the notice's own button, and asks about a kind it wasn't asked about before", () => {
    const all = open(undefined, KINDS_PAGE);
    all.click("[data-gf-consent-notice] [data-gf-consent-accept]");
    expect(all.page.bodyRan).toBe(1);
    expect(all.document.querySelector("iframe")?.getAttribute("src")).not.toBeNull();

    // Agreed to other sites' content before the site added statistics: that loads, and the notice asks about the rest.
    const before = open(answer(true), KINDS_PAGE);
    expect(before.document.querySelector("iframe")?.getAttribute("src")).not.toBeNull();
    expect(before.page.bodyRan).toBeUndefined();
    expect(before.notice().hidden).toBe(false);
  });

  it("asks again after a player's button until every kind has an answer", () => {
    const { notice, click } = open(undefined, KINDS_PAGE);
    click(".player [data-gf-consent-accept]");
    expect(notice().hidden).toBe(false);
    click("[data-gf-consent-notice] [data-gf-consent-decline]");
    expect(notice().hidden).toBe(true);
  });
});

describe("consent settings", () => {
  it("fill in the notice's words, and take each language's own", () => {
    const settings = siteSettingsSchema.parse({
      version: 1,
      consent: { accept: "OK", policy: "/privacy" },
      languages: [{ code: "es" }],
      translations: { es: { consent: { accept: "Aceptar", message: " " } } },
    });
    expect(settings.consent).toMatchObject({ accept: "OK", decline: "No, thanks", policy: "/privacy" });
    const spanish = localizedSettings(settings, "es").consent;
    expect(spanish).toMatchObject({ accept: "Aceptar", policy: "/privacy" });
    // An empty translation leaves the main language's words, which, kept as they come, are in Spanish's own.
    expect(spanish?.message).toMatch(/^Este sitio muestra/);
    expect(
      localizedSettings({ ...settings, consent: { ...settings.consent, message: "Ours" } } as typeof settings, "es")
        .consent?.message,
    ).toBe("Ours");
  });

  it("come in the site's main language, and in each language's own words where an owner kept them as they come", () => {
    const spanish = siteSettingsSchema.parse({
      version: 1,
      language: "es",
      consent: { decline: "Ahora no" },
      languages: [{ code: "en" }],
    });
    expect(spanish.consent).toMatchObject({ accept: "Permitir", decline: "Ahora no", policyLabel: "Privacidad" });
    // English pages get English words, but the words an owner wrote stay as they are.
    expect(localizedSettings(spanish, "en").consent).toMatchObject({ accept: "Allow", decline: "Ahora no" });
    // A language there are no words for keeps the main language's.
    expect(siteSettingsSchema.parse({ version: 1, language: "fr", consent: {} }).consent?.accept).toBe("Allow");
  });

  it("are left out where the site doesn't ask", () => {
    expect(siteSettingsSchema.parse({ version: 1 }).consent).toBeUndefined();
  });

  it("ask about other sites' content, and the kinds the site's code is for", () => {
    const consent = (value: object) => siteSettingsSchema.parse({ version: 1, consent: value }).consent;
    const plain = consent({});
    expect(plain).toMatchObject({ days: 180, code: { head: "content", body: "content" } });
    expect(plain && consentKinds(plain)).toEqual(["content"]);
    const mixed = consent({ days: 30, code: { head: "marketing", body: "statistics" } });
    expect(mixed && consentKinds(mixed)).toEqual(["content", "statistics", "marketing"]);
    expect(heldCode(mixed, "head")).toBe("marketing");
    const needed = consent({ code: { head: "needed" } });
    expect(needed && consentKinds(needed)).toEqual(["content"]);
    expect(heldCode(needed, "head")).toBe(false);
    expect(heldCode(needed, "body")).toBe("content");
    expect(heldCode(undefined, "body")).toBe(false);
    // Longer than 13 months isn't an answer regulators accept.
    expect(siteSettingsSchema.safeParse({ version: 1, consent: { days: 396 } }).success).toBe(false);
  });
});

describe("held-back head code", () => {
  it("keeps meta tags in the page and writes the rest again as they were", () => {
    const elements = parseHeadCode(
      '<meta name="google-site-verification" content="abc"><script async src="https://example.com/a.js?x=1&amp;y=&quot;2&quot;"></script><link rel="stylesheet" href="https://example.com/a.css">',
    );
    expect(elements.map((element) => isHeldHeadElement(element))).toEqual([false, true, true]);
    expect(elements.slice(1).map(headElementHtml).join("")).toBe(
      '<script async src="https://example.com/a.js?x=1&amp;y=&quot;2&quot;"></script><link rel="stylesheet" href="https://example.com/a.css">',
    );
  });

  it("keeps the site's own links in the page, holding back links to other sites", () => {
    const elements = parseHeadCode(
      [
        '<link rel="stylesheet" href="/extra.css">',
        '<link rel="manifest" href="site.webmanifest">',
        '<link rel="icon" href="https://example.org/icon.png">',
        '<link rel="preconnect" href="//fonts.example.com">',
        '<link rel="stylesheet" href="https://cdn.example.com/a.css">',
        '<script src="/local.js"></script>',
        '<noscript><img src="https://tracker.example.com/p.gif"></noscript>',
      ].join(""),
    );
    expect(elements.map((element) => isHeldHeadElement(element, "https://example.org"))).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
    // Without the Site address, a full address is another site's.
    expect(isHeldHeadElement(elements[2] as (typeof elements)[number])).toBe(true);
  });

  it("holds back what a string that looks like a comment, or a backslash, would hide", () => {
    const elements = parseHeadCode(
      [
        '<style>.a{content:"/*"}body{background:url(https://tracker.example/p.gif)}.b{content:"*/"}</style>',
        '<link rel="stylesheet" href="/\\tracker.example/x.css">',
        '<link rel="stylesheet" href="/\t/tracker.example/x.css">',
        "<style>/* url(https://tracker.example/in-a-comment.png) */ .a{color:red}</style>",
      ].join("\n"),
    );
    expect(elements.map((element) => isHeldHeadElement(element, "https://example.org"))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("reads an address as the URL parser does: controls at its ends, backslashes, and slashes after the scheme", () => {
    const held = (href: string) =>
      isHeldHeadElement(
        {
          tag: "link",
          attributes: [
            ["rel", "stylesheet"],
            ["href", href],
          ],
        } as HeadElement,
        "https://example.org",
      );
    for (const href of [
      "\u0001//tracker.example/x.css",
      " \u001f\\\\tracker.example/x.css",
      "https:\\\\tracker.example/x.css",
      "HTTPS:\\/tracker.example/x.css",
      "http://example.org/x.css",
    ]) {
      expect(held(href), JSON.stringify(href)).toBe(true);
    }
    // With one slash, or none, after the site's own scheme, it's a path on the site.
    for (const href of [
      "/x.css",
      "x.css",
      "https://example.org/x.css",
      "\u0001/x.css",
      "https:x.css",
      "https:/x.css",
    ]) {
      expect(held(href), JSON.stringify(href)).toBe(false);
    }
  });

  it("holds back a link by any copy of its href, its imagesrcset, and a refresh by any copy of http-equiv", () => {
    const held = (html: string) => isHeldHeadElement(parseHeadCode(html)[0] as HeadElement, "https://example.org");
    expect(held('<link rel="stylesheet" href="/a.css" href="https://tracker.example/a.css">')).toBe(true);
    expect(held('<link rel="stylesheet" href="https://tracker.example/a.css" href="/a.css">')).toBe(true);
    expect(
      held('<link rel="preload" as="image" href="/a.png" imagesrcset="/a.png 1x, https://tracker.example/b.png 2x">'),
    ).toBe(true);
    expect(held('<link rel="preload" as="image" href="/a.png" imagesrcset="/a.png 1x, /b.png 2x">')).toBe(false);
    expect(held('<meta http-equiv="content-type" http-equiv="refresh" content="0;url=https://tracker.example">')).toBe(
      true,
    );
  });

  it("holds back styles that load from other sites, a base, and a refresh", () => {
    const held = (html: string) => isHeldHeadElement(parseHeadCode(html)[0] as HeadElement, "https://example.org");
    expect(held("<style>@import url(https://tracker.example.com/a.css);</style>")).toBe(true);
    expect(held('<style>@import "//tracker.example.com/a.css";</style>')).toBe(true);
    expect(held("<style>body { background: url('https://tracker.example.com/p.gif') }</style>")).toBe(true);
    expect(held("<style>body { background: u\\72l(https://tracker.example.com/p.gif) }</style>")).toBe(true);
    // Minified CSS writes `@import` with no space after it, as taking a comment out can leave it.
    expect(held('<style>@import"https://tracker.example.com/a.css";</style>')).toBe(true);
    expect(held("<style>@import/**/'https://tracker.example.com/a.css';</style>")).toBe(true);
    expect(held('<style>@\\69mport "https://tracker.example.com/a.css";</style>')).toBe(true);
    // `image-set()` loads a plain string.
    expect(held('<style>body { background: image-set("https://tracker.example.com/p.png" 1x) }</style>')).toBe(true);
    expect(held('<style>body { background: -webkit-image-set("/media/a.png" 1x) }</style>')).toBe(false);
    // `#url(` is a hash, never a url(, so the comment after it hides nothing that follows.
    expect(
      held('<style>body{--x:#url(/* ) " */);background:image-set("https://tracker.example/x.png" 1x)}</style>'),
    ).toBe(true);
    // As browsers read it: `image-set(` in a string opens nothing, an unquoted `url()` holds its quotes, and a
    // string ends at a line break.
    const later = 'b { background: image-set("https://tracker.example.com/p.png" 1x) }';
    expect(held(`<style>a::before { content: "image-set(" } ${later}</style>`)).toBe(true);
    expect(held(`<style>a { background: url(/media/x'y.png) } ${later}</style>`)).toBe(true);
    expect(held(`<style>a { content: 'x\n} ${later} c { content: '}</style>`)).toBe(true);
    expect(held(`<style>a { background: url( "/media/x)y.png") } ${later}</style>`)).toBe(true);
    expect(held(`<style>a { background: url(\u00a0'/media/x.png) } ${later}</style>`)).toBe(true);
    expect(held('<base href="https://elsewhere.example.com/">')).toBe(true);
    expect(held('<meta http-equiv="Refresh" content="0; url=https://elsewhere.example.com/">')).toBe(true);
    // What loads only from the site, or nothing, stays.
    expect(held("<style>body { color: red; background: url(/media/a.png) }</style>")).toBe(false);
    expect(
      held(
        "<style>@import url(https://example.org/extra.css); a { background: url(data:image/png;base64,AA) }</style>",
      ),
    ).toBe(false);
    expect(held('<meta name="theme-color" content="#fff">')).toBe(false);
  });

  it("finds code that would end the template it's held in", () => {
    expect(endsHeldTemplate("<script>document.write('</TEMPLATE >')</script>")).toBe(true);
    expect(endsHeldTemplate("<script>var t = document.createElement('template')</script>")).toBe(false);
  });

  it("names where a held-back player is from", () => {
    expect(consentSource("https://www.youtube-nocookie.com/embed/abc")).toBe("youtube-nocookie.com");
    expect(consentSource("not an address")).toBe("not an address");
  });
});
