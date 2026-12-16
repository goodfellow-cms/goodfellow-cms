import { describe, expect, it } from "vitest";
import { cssImageSetStrings, withoutCssComments } from "./css-comments.js";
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
