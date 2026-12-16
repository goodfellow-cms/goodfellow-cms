import { siteSettingsSchema } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { strings as esStrings } from "./languages/es-strings.js";
import { cssProblem, sameAsError, validate } from "./settings-screen.js";
import type { Translate } from "./strings.js";

const esT: Translate = (key) => esStrings[key];

const baseSettings = () => siteSettingsSchema.parse({ version: 1, title: "St. Joseph" });

describe("sameAsError", () => {
  it("translates invalid profile URL errors in Spanish", () => {
    const { errors } = validate({ ...baseSettings(), sameAs: ["not-a-url"] });
    expect(sameAsError(errors, esT)).toBe(esStrings["general.sameAsInvalid"]);
  });

  it("translates too-many profile URL errors in Spanish", () => {
    const sameAs = Array.from({ length: 21 }, (_, i) => `https://example.org/profile-${i}`);
    const { errors } = validate({ ...baseSettings(), sameAs });
    expect(sameAsError(errors, esT)).toBe(esStrings["general.sameAsTooMany"]);
  });

  it("returns undefined for valid profile URLs", () => {
    const { errors } = validate({ ...baseSettings(), sameAs: ["https://github.com/example"] });
    expect(sameAsError(errors, esT)).toBeUndefined();
  });
});

describe("cssProblem", () => {
  const t: Translate = (key, values) =>
    Object.entries(values ?? {}).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      esStrings[key],
    );

  it("names the rules a build would refuse, and nothing for CSS that loads no file", () => {
    expect(cssProblem(t, '.a { color: red; }\n@import "https://fonts.example/a.css";')).toBeUndefined();
    // Listed in the page's language, which the admin panel sets and tests leave as English.
    expect(cssProblem(t, '@plugin "./x.js";\n@config "./y.js";')).toContain("usar @plugin and @config,");
  });
});
