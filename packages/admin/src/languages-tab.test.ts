import type { SiteSettings } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { cleanLanguages } from "./languages-tab.js";

const settings = (translations: SiteSettings["translations"]) =>
  ({
    title: "Site",
    language: "en",
    languages: [{ code: "es" }, { code: "fr" }],
    translations,
  }) as unknown as SiteSettings;

describe("cleanLanguages", () => {
  it("keeps a language's skip link words, trimmed", () => {
    expect(cleanLanguages(settings({ es: { skipLink: "  Ir al contenido " } })).translations).toEqual({
      es: { skipLink: "Ir al contenido" },
    });
  });

  it("leaves out empty skip link words", () => {
    expect(cleanLanguages(settings({ es: { skipLink: "  " }, fr: { skipLink: "" } })).translations).toBeUndefined();
  });
});
