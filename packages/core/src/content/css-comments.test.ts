import { describe, expect, it } from "vitest";
import { cssImageSetStrings, customCssBuildProblem, customCssBuildRules, withoutCssComments } from "./css-comments.js";
import { themeCssLoads } from "./themes.js";

describe("withoutCssComments", () => {
  it("takes comments out, but never inside a string or an unquoted url(), as browsers read them", () => {
    expect(withoutCssComments("a{color:red/* note */}")).toBe("a{color:red }");
    expect(withoutCssComments('a{content:"/*"}/* note */')).toBe('a{content:"/*"} ');
    // An unquoted address is one token to its ")", so a "/*" in it starts no comment.
    const css = "a{b:url(/*);c:url(https://tracker.example/x.png);d:url(*/)}";
    expect(withoutCssComments(css)).toBe(css);
    expect(withoutCssComments("a{b:u\\72l(/*);c:URL(https://tracker.example/x.png);d:url(*/)}")).toContain(
      "tracker.example",
    );
    // A quoted one is a string as any other, and a name that only ends in "url" is a function of its own.
    expect(withoutCssComments('a{b:url( "/*" )}/* x */')).toBe('a{b:url( "/*" )} ');
    expect(withoutCssComments("a{b:myurl(/*);c:1*/)}")).toBe("a{b:myurl( )}");
  });

  it("reads a url( ending a longer name as that function's, so an image-set() inside it is still read", () => {
    const css = 'a{background:xurl(image-set("https://tracker.example/x.png" 1x))}';
    expect(cssImageSetStrings(css)).toEqual(["https://tracker.example/x.png"]);
    expect(themeCssLoads(css)).toContain("https://tracker.example/x.png");
    // A url( at a name's start is still one.
    expect(cssImageSetStrings('a{background:url(image-set("x" 1x))}')).toEqual([]);
  });

  it("carries a string over an escaped CR LF, as one line break", () => {
    const css = 'a{content:"/*"} b{content:"\\\r\n*/*"} c{background:url(https://tracker.example/x)} d{content:"*/"}';
    expect(withoutCssComments(css)).toBe(css);
    expect(themeCssLoads(css)).toContain("https://tracker.example/x");
  });

  it("reads `#url(` and `@url(` as a hash or at-keyword, never a url(, so a comment after them is one", () => {
    const css = 'body{--x:#url(/* ) " */);background:image-set("https://tracker.example/x.png" 1x)}';
    expect(withoutCssComments(css)).toBe('body{--x:#url( );background:image-set("https://tracker.example/x.png" 1x)}');
    expect(cssImageSetStrings(withoutCssComments(css))).toEqual(["https://tracker.example/x.png"]);
    expect(themeCssLoads(css)).toContain("https://tracker.example/x.png");
    expect(withoutCssComments('a{b:@url(/* ) " */)}')).toBe("a{b:@url( )}");
    // A real url( still holds its "/*" as an address.
    expect(withoutCssComments("a{b:url(/*)}")).toBe("a{b:url(/*)}");
  });

  it("reads a NUL as U+FFFD, part of a name, so `<NUL>url(` is another function and a comment after it is one", () => {
    for (const before of ["\u0000", "\ufffd"]) {
      const css = `body{--x:${before}url(/* ) " */);background:image-set("https://tracker.example/x.png" 1x)}`;
      expect(withoutCssComments(css), JSON.stringify(before)).toBe(
        `body{--x:${before}url( );background:image-set("https://tracker.example/x.png" 1x)}`,
      );
      expect(themeCssLoads(css), JSON.stringify(before)).toContain("https://tracker.example/x.png");
    }
    // A NUL before a url( with something between still leaves the url( its own.
    expect(withoutCssComments("a{b:\u0000 url(/*)}")).toBe("a{b:\u0000 url(/*)}");
  });

  it("leaves a space where a comment was, as CSS reads one, so a url() after it is still seen", () => {
    expect(withoutCssComments("a{b:c/**/d}")).toBe("a{b:c d}");
    const css = "a{background:no-repeat/**/url(https://tracker.example/x.png)}";
    expect(themeCssLoads(css)).toContain("https://tracker.example/x.png");
    const set = 'a{background:no-repeat/**/image-set("https://tracker.example/x.png" 1x)}';
    expect(cssImageSetStrings(withoutCssComments(set))).toEqual(["https://tracker.example/x.png"]);
  });

  it("lets a theme's checks see the address", () => {
    expect(themeCssLoads("a{b:url(/*);c:url(https://tracker.example/x.png);d:url(*/)}")).toContain(
      "https://tracker.example/x.png",
    );
  });
});

describe("customCssBuildRules", () => {
  it("finds the rules that make Tailwind load a file in the build, each once", () => {
    expect(customCssBuildRules('@plugin "../x.mjs";\n.a{color:red}')).toEqual(["@plugin"]);
    expect(customCssBuildRules('@config "./tailwind.config.js"; @plugin "a"; @plugin "b";')).toEqual([
      "@config",
      "@plugin",
    ]);
    expect(customCssBuildRules('@reference "./x.css"; @source "../../"; @tailwind utilities;')).toEqual([
      "@reference",
      "@source",
      "@tailwind",
    ]);
    // Nested inside another rule, it's read all the same.
    expect(customCssBuildRules('@media screen { @plugin "./x.js"; }')).toEqual(["@plugin"]);
  });

  it("reads names whatever their case or escapes", () => {
    expect(customCssBuildRules('@PLUGIN "./x.js";')).toEqual(["@plugin"]);
    expect(customCssBuildRules('@\\70lugin "./x.js";')).toEqual(["@plugin"]);
    expect(customCssBuildRules('@\\000070 lugin "./x.js";')).toEqual(["@plugin"]);
    expect(customCssBuildRules('@p\\lugin "./x.js";')).toEqual(["@plugin"]);
    // A comment can't hide one, as Tailwind takes comments out before reading rules.
    expect(customCssBuildRules('/* note */@plugin/* x */"./x.js";')).toEqual(["@plugin"]);
  });

  it("leaves names alone inside comments, strings and unquoted url()s", () => {
    expect(customCssBuildRules('/* @plugin "./x.js"; */ .a{content:"@plugin \\"x\\""}')).toEqual([]);
    expect(customCssBuildRules(".a{background:url(https://x.example/@plugin.png)}")).toEqual([]);
    expect(customCssBuildRules(".a{content:'email@source.example'}")).toEqual([]);
  });

  it("reads through an unquoted url() holding what Tailwind, which doesn't know url(), would end a rule or start a string at", () => {
    expect(customCssBuildRules('a{b:url(x;}@plugin "./x.mjs";)}')).toEqual(["@plugin"]);
    expect(customCssBuildRules('a{b:url(x{}@plugin "./x.mjs";)}')).toEqual(["@plugin"]);
    // A quote in it starts a string for Tailwind, which ends at the next quote, past the url()'s end.
    expect(customCssBuildRules('a{b:url(x")}"@plugin "./x.mjs";')).toEqual(["@plugin"]);
    expect(customCssBuildRules("a{b:url(x')}'@plugin './x.mjs';")).toEqual(["@plugin"]);
  });

  it("reads a /* in an unquoted url() as Tailwind does too, where it starts a comment", () => {
    // A browser reads the /* as part of the address and the quote after it as a string; Tailwind reads a comment.
    expect(customCssBuildRules('a{b:url(/*) " */ } @plugin "./x.js"; c{d:"x"}')).toEqual(["@plugin"]);
    expect(customCssBuildRules("a{b:url(/*) ' */ } @config './x.js'; c{d:'x'}")).toEqual(["@config"]);
    // A comment inside an address that holds only an address hides nothing.
    expect(customCssBuildRules(".a{background:url(https://x.example/a/*b*/c.png)}")).toEqual([]);
  });

  it("joins a name split by a comment, as Tailwind does, which reads no break there", () => {
    expect(customCssBuildRules('@pl/**/ugin "./x.mjs";')).toEqual(["@plugin"]);
    expect(customCssBuildRules('@con/* a */fig "./c.js";')).toEqual(["@config"]);
    expect(customCssBuildRules('@im/**/port "./y.css";')).toEqual(["@import"]);
    expect(customCssBuildRules('@ref/**/erence "./r.css";')).toEqual(["@reference"]);
    expect(customCssBuildRules('@sou/**/rce "../";')).toEqual(["@source"]);
    expect(customCssBuildRules("@tail/**/wind utilities;")).toEqual(["@tailwind"]);
    // As browsers read it, a comment is a break, so `@pl` and `ugin` are two names; either reading is listed.
    expect(withoutCssComments("@pl/**/ugin")).toBe("@pl ugin");
    expect(withoutCssComments("@pl/**/ugin", false)).toBe("@plugin");
  });

  it("leaves rules that load nothing, and @import of a web address, which Tailwind leaves to browsers", () => {
    const css = [
      '@import "https://fonts.googleapis.com/css2?family=Lora";',
      "@import url(https://fonts.googleapis.com/css2?family=Inter);",
      "@import url( 'http://example.com/a.css' ) screen;",
      "@media (min-width: 40rem) { .a { @apply text-lg; } }",
      "@font-face { font-family: X; src: url(/fonts/x.woff2); }",
      "@layer base { h1 { color: red; } } @supports (display:grid) {} @keyframes k {} @utility u { color: red; }",
      "@theme { --color-x: red; } @custom-variant dark (&:is(.dark *));",
    ].join("\n");
    expect(customCssBuildRules(css)).toEqual([]);
  });

  it("refuses @import of anything Tailwind would read as a file", () => {
    expect(customCssBuildRules('@import "./other.css";')).toEqual(["@import"]);
    expect(customCssBuildRules("@import url(../x.css);")).toEqual(["@import"]);
    expect(customCssBuildRules('@import "tailwindcss" source("../../");')).toEqual(["@import"]);
    // Tailwind leaves only lower-case http:// and https:// alone, with no escapes, which it doesn't read.
    expect(customCssBuildRules('@import "HTTPS://example.com/a.css";')).toEqual(["@import"]);
    expect(customCssBuildRules('@import "https\\:\\/\\/example.com/a.css";')).toEqual(["@import"]);
    expect(customCssBuildRules('@import "//example.com/a.css";')).toEqual(["@import"]);
    expect(customCssBuildRules("@import;")).toEqual(["@import"]);
    expect(customCssBuildRules('@\\69mport "./x.css";')).toEqual(["@import"]);
  });

  it("catches build rules after an escaped comment closer in Tailwind's reading", () => {
    expect(customCssBuildRules('/* \\*/ " */ @plugin "./x.mjs"; /* " */')).toEqual(["@plugin"]);
    expect(customCssBuildRules('/* \\\\*/ @plugin "./x.mjs";')).toEqual(["@plugin"]);
  });

  it("catches build rules after an unterminated string in Tailwind's reading, but not inside a closed one", () => {
    expect(customCssBuildRules("a{content:\"; } @plugin './probe.mjs';")).toEqual(["@plugin"]);
    expect(customCssBuildRules("a{content:\"; } @plugin './probe.mjs';\";}")).toEqual([]);
    expect(customCssBuildRules('a{content:"\f/*";} @plugin \'./probe.mjs\'; /*"*/')).toEqual(["@plugin"]);
    expect(customCssBuildRules('a{content:"\r/*";} @plugin \'./probe.mjs\'; /*"*/')).toEqual(["@plugin"]);
  });

  it("takes time in proportion to the CSS's length", () => {
    const start = performance.now();
    customCssBuildRules(`${"@import ".repeat(20000)}${"url(".repeat(20000)}`);
    customCssBuildRules("@import url(".repeat(20000));
    customCssBuildRules(`@import "${"@import '".repeat(20000)}`);
    // Each url( has no ), and the ; after it means it's read through, so each could read on to the end.
    customCssBuildRules("@import url(;".repeat(20000));
    // A single trailing ; makes every unclosed url( read through, so the syntax search must not rescan.
    customCssBuildRules(`${"@import url(https://x ".repeat(20000)};`);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("reads each web address once, even where none has its )", () => {
    // Each address runs on to the end of the CSS, and the ; after it means the next @import is read too.
    const time = (count: number) => {
      const css = "@import url(https://x;".repeat(count);
      const start = performance.now();
      customCssBuildRules(css);
      return performance.now() - start;
    };
    time(5000);
    const small = time(5000);
    expect(time(80000)).toBeLessThan(Math.max(small, 5) * 64);
  });
});

describe("customCssBuildProblem", () => {
  it("names each rule, or says nothing where there's none", () => {
    expect(customCssBuildProblem(".a{color:red}")).toBeUndefined();
    expect(customCssBuildProblem('@plugin "x";')).toContain("uses @plugin, which");
    expect(customCssBuildProblem('@plugin "x"; @config "y";')).toContain("uses @plugin and @config,");
    expect(customCssBuildProblem('@plugin "x"; @config "y"; @source "z";')).toContain(
      "uses @plugin, @config, and @source,",
    );
  });
});
