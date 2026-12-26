import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("the blocks' classes", () => {
  it("move nothing for visitors who ask for less motion", () => {
    const dir = new URL("./", import.meta.url);
    let moving = 0;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".tsx") || /\.(test|native)\.tsx$/.test(file)) continue;
      // Every string of classes, whichever part it's for.
      for (const [classes] of readFileSync(new URL(file, dir), "utf8").matchAll(/"[^"\n]*"/g)) {
        if (!/(^|["\s:])(transition-transform|transition-all|animate-(?!none))/.test(classes)) continue;
        moving += 1;
        expect(classes, file).toMatch(/motion-(reduce|safe):/);
      }
    }
    expect(moving).toBeGreaterThan(0);
  });
});

describe("styles.css", () => {
  it("lets highlighted code in Markdown's lists and quotes scroll, since the keyboard can focus it", () => {
    expect(css).toMatch(/\.gf-prose pre\.shiki\[role="group"\] \{\s*overflow-x: auto;/);
  });

  it("keeps right-aligned text's shorter lines against the right edge", () => {
    const capped = /\.gf-prose :where\(([^)]+)\) \{\s*max-width:/.exec(css)?.[1];
    expect(capped).toBeDefined();
    const right = new RegExp(`\\.gf-prose\\.text-right :where\\(${capped}\\) \\{\\s*margin-inline-start: auto;`);
    expect(css).toMatch(right);
  });

  it("opens a menu's submenus on focus only where the script that opens them hasn't run", () => {
    const focus = css.match(/^.*li:focus-within > \[data-gf-submenu\].*$/gm) ?? [];
    expect(focus).toHaveLength(2);
    for (const selector of focus) expect(selector).toContain(":root:not([data-gf-menus]) ");
    expect(css).toMatch(/\[data-gf-submenu-button\]\[aria-expanded="true"\] \+ \[data-gf-submenu\]/);
    // Not with `rotate`, which the arrows of the next level set themselves.
    expect(css).toMatch(/\[aria-expanded="true"\] > svg \{\s*scale: -1;/);
    // Where the pointer can't hover, a tap would leave one open.
    expect(css.replace(/@media [^{]*\(hover: hover\) \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "")).not.toContain("li:hover");
  });
});
