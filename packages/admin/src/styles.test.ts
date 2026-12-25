import { readFileSync } from "node:fs";
import { contrastRatio } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const css = read("styles.css");

/** Both sides of a color, light then dark. */
function token(name: string): [string, string] {
  const found = new RegExp(`--gfa-${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`).exec(css);
  if (!found?.[1] || !found[2]) throw new Error(`--gfa-${name} isn't two hex colors`);
  return [found[1], found[2]];
}

/** What a rule with exactly this selector says. */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {\n`);
  if (at === -1) throw new Error(`no rule for ${selector}`);
  return css.slice(at, css.indexOf("\n}", at));
}

describe("the admin panel's styles", () => {
  it.each(["styles.css", "plugin.css"])("sizes %s's text in rem, so it follows the browser's own text size", (name) => {
    expect(read(name).match(/font(?:-size)?:[^;{}]*\d(?:px|pt)\b[^;{}]*;/g)).toBeNull();
  });

  it("draws fields' edges, and what the arrow keys chose, so they can be told from what's around them", () => {
    for (const selector of [".gfa-puck-input", ".gfa-goto input"]) {
      expect(rule(selector), selector).toContain("border: 1px solid var(--gfa-input-border);");
    }
    for (const selector of ['.gfa-goto-option[aria-selected="true"]', ".gfa-font-option-active"]) {
      expect(rule(selector), selector).toContain("outline: 2px solid var(--gfa-accent);");
    }
    for (const surface of ["surface", "surface-raised", "bg"]) {
      token(surface).forEach((color, side) => {
        for (const edge of ["input-border", "accent"]) {
          expect(contrastRatio(token(edge)[side] ?? "", color), `${edge} on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      });
    }
  });

  it("keeps the page behind a dialog where it is while the dialog scrolls", () => {
    expect(rule(".gfa-dialog:modal")).toContain("overscroll-behavior: contain;");
    expect(rule(".gfa-dialog::backdrop")).toContain("overscroll-behavior: contain;");
  });
});
