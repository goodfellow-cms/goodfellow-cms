import type { SiteSettings } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { skipLinkLanguage, skipLinkWords } from "./page-body-shared.js";

describe("the skip link's words", () => {
  const settings = {
    version: 1,
    title: "Site",
    language: "en",
    languages: [{ code: "es" }],
  } as unknown as SiteSettings;

  it("follow a page's address", () => {
    expect(skipLinkWords(skipLinkLanguage({ settings, path: "/es/about" }))).toBe("Saltar al contenido");
    expect(skipLinkWords(skipLinkLanguage({ settings, path: "/about" }))).toBe("Skip to content");
  });

  it("follow the language a layout shared by every page is shown in, since it has no address", () => {
    const spanish = { ...settings, language: "es", mainLanguage: "en" } as SiteSettings;
    expect(skipLinkWords(skipLinkLanguage({ settings: spanish, path: "" }))).toBe("Saltar al contenido");
    expect(skipLinkWords(skipLinkLanguage({ settings, path: "" }))).toBe("Skip to content");
  });
});
