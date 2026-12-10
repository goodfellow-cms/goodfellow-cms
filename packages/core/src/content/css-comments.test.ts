import { describe, expect, it } from "vitest";
import { withoutCssComments } from "./css-comments.js";
import { themeCssLoads } from "./themes.js";

describe("withoutCssComments", () => {
  it("takes comments out, but never inside a string or an unquoted url(), as browsers read them", () => {
    expect(withoutCssComments("a{color:red/* note */}")).toBe("a{color:red}");
    expect(withoutCssComments('a{content:"/*"}/* note */')).toBe('a{content:"/*"}');
    // An unquoted address is one token to its ")", so a "/*" in it starts no comment.
    const css = "a{b:url(/*);c:url(https://tracker.example/x.png);d:url(*/)}";
    expect(withoutCssComments(css)).toBe(css);
    expect(withoutCssComments("a{b:u\\72l(/*);c:URL(https://tracker.example/x.png);d:url(*/)}")).toContain(
      "tracker.example",
    );
    // A quoted one is a string as any other, and a name that only ends in "url" is a function of its own.
    expect(withoutCssComments('a{b:url( "/*" )}/* x */')).toBe('a{b:url( "/*" )}');
    expect(withoutCssComments("a{b:myurl(/*);c:1*/)}")).toBe("a{b:myurl()}");
  });

  it("carries a string over an escaped CR LF, as one line break", () => {
    const css = 'a{content:"/*"} b{content:"\\\r\n*/*"} c{background:url(https://tracker.example/x)} d{content:"*/"}';
    expect(withoutCssComments(css)).toBe(css);
    expect(themeCssLoads(css)).toContain("https://tracker.example/x");
  });

  it("lets a theme's checks see the address", () => {
    expect(themeCssLoads("a{b:url(/*);c:url(https://tracker.example/x.png);d:url(*/)}")).toContain(
      "https://tracker.example/x.png",
    );
  });
});
