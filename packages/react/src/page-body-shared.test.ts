import type { SiteSettings } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { skipLinkWords } from "./page-body-shared.js";

describe("the skip link's words", () => {
  const settings = {
    version: 1,
    title: "Site",
    language: "en",
    languages: [{ code: "es" }, { code: "fr" }],
  } as unknown as SiteSettings;

  it("follow a page's address", () => {
    expect(skipLinkWords({ settings, path: "/es/about" })).toBe("Saltar al contenido");
    expect(skipLinkWords({ settings, path: "/about" })).toBe("Skip to content");
  });

  it("follow the language a layout shared by every page is shown in, since it has no address", () => {
    const spanish = { ...settings, language: "es", mainLanguage: "en" } as SiteSettings;
    expect(skipLinkWords({ settings: spanish, path: "" })).toBe("Saltar al contenido");
    expect(skipLinkWords({ settings, path: "" })).toBe("Skip to content");
  });

  it("are the site's own where it has some, in each language, for languages without words of their own", () => {
    const french = {
      ...settings,
      language: "fr",
      languages: [{ code: "en" }],
      skipLink: "Aller au contenu",
      translations: { en: { skipLink: "Jump to the page" } },
    } as unknown as SiteSettings;
    expect(skipLinkWords({ settings: french, path: "/a-propos" })).toBe("Aller au contenu");
    expect(skipLinkWords({ settings: french, path: "/en/about" })).toBe("Jump to the page");
    // A layout shown in English, whose settings are the language's own.
    const inEnglish = { ...french, language: "en", mainLanguage: "fr" } as unknown as SiteSettings;
    expect(skipLinkWords({ settings: inEnglish, path: "" })).toBe("Jump to the page");
    // Without words of its own, the default: in English, since there are none in French yet.
    const { skipLink: _own, ...plain } = french as SiteSettings & { skipLink?: string };
    expect(skipLinkWords({ settings: plain as SiteSettings, path: "/a-propos" })).toBe("Skip to content");
    // Words of only spaces count as none.
    expect(skipLinkWords({ settings: { ...settings, skipLink: "  " }, path: "/about" })).toBe("Skip to content");
  });
});
