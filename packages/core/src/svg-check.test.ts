import { describe, expect, it } from "vitest";
import { isCleanSvg, MAX_SVG_DEPTH, unsafeMediaChanges } from "./svg-check.js";
import { cssWithoutOutsideAddresses } from "./svg-rules.js";

const svg = (body: string, attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${attributes}>${body}</svg>`;

describe("whether an SVG is clean", () => {
  it("is true of what the admin panel's cleaning leaves", () => {
    expect(
      isCleanSvg(svg('<rect width="4" height="4" fill="url(#g)"/><a href="https://example.org"><text>Hi</text></a>')),
    ).toBe(true);
    expect(isCleanSvg(`<?xml version="1.0"?>\n${svg('<use xlink:href="#icon"/><image href="/media/a.png"/>')}\n`)).toBe(
      true,
    );
    expect(isCleanSvg(svg("<style><![CDATA[.a{fill:red}]]></style><g/>"))).toBe(true);
    expect(isCleanSvg(`<?xml version="1.0" encoding="UTF-8"?>${svg("<g/>")}`)).toBe(true);
    expect(isCleanSvg(`<?xml version='1.0' encoding='utf8'?>${svg("<g/>")}`)).toBe(true);
    // Any of UTF-8's names that browsers know.
    expect(isCleanSvg(`<?xml version="1.0" encoding="unicode-1-1-utf-8"?>${svg("<g/>")}`)).toBe(true);
  });

  it("is false of a file a browser could read in another encoding than the check's UTF-8", () => {
    expect(isCleanSvg(`<?xml version="1.0" encoding="ISO-2022-JP"?>${svg("<text>Hi</text>")}`)).toBe(false);
    expect(isCleanSvg(`<?xml version="1.0" encoding="UTF-16"?>${svg("<g/>")}`)).toBe(false);
    expect(isCleanSvg(`<?xml version="1.0" encoding=""?>${svg("<g/>")}`)).toBe(false);
    expect(isCleanSvg(svg("<text>\u001b$BHi\u001b(B</text>"))).toBe(false);
  });

  it("is false of anything that could run code or load from another site", () => {
    for (const body of [
      "<script>alert(1)</script>",
      '<rect onload="alert(1)"/>',
      '<a href="javascript:alert(1)"><text>x</text></a>',
      '<a href="&#106;avascript:alert(1)"><text>x</text></a>',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>',
      '<g xmlns="http://www.w3.org/1999/xhtml"><script>x</script></g>',
      '<html:script xmlns:html="http://www.w3.org/1999/xhtml">x</html:script>',
      '<use href="https://tracker.example/a.svg#x"/>',
      '<use href="/\\tracker.example/a.svg#x"/>',
      '<rect fill="URL(https://tracker.example/b.svg#p)"/>',
      '<style>@import "https://tracker.example/c.css";</style>',
      '<style>@im@import;port "https://tracker.example/c.css";</style>',
      "<style>.a{background:url(https://tracker.example/e.png</style>",
      "<style>.a{background:\\75 rl(https://tracker.example/d.png)}</style>",
      '<animate attributeName="href" to="javascript:alert(1)"/>',
      '<animate attributeName="a:href" to="https://tracker.example/"/>',
      '<animate attributeName="a:onclick" to="alert(1)"/>',
      "<!-- a comment -->",
      '<?xml-stylesheet href="https://evil.example/x.xsl"?>',
    ]) {
      expect(isCleanSvg(svg(body)), body).toBe(false);
    }
    expect(isCleanSvg(`<!DOCTYPE svg [<!ENTITY x "<script>alert(1)</script>">]>${svg("<text>&x;</text>")}`)).toBe(
      false,
    );
    expect(isCleanSvg('<?xml-stylesheet href="x.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>')).toBe(false);
    expect(isCleanSvg("<svg><rect/></svg>")).toBe(false);
    expect(isCleanSvg('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>')).toBe(false);
    expect(isCleanSvg(`${svg("<g/>")}${svg("<g/>")}`)).toBe(false);
  });
});

describe("an SVG's nesting", () => {
  it("is read only as deep as drawings go, and answers false past that rather than failing", () => {
    // The svg element, then `depth` groups, then a shape, self-closing or not.
    const nested = (depth: number, shape = '<rect width="1" height="1"/>') =>
      svg(`${"<g>".repeat(depth)}${shape}${"</g>".repeat(depth)}`);
    const closed = '<rect width="1" height="1"></rect>';
    expect(isCleanSvg(nested(MAX_SVG_DEPTH - 2))).toBe(true);
    expect(isCleanSvg(nested(MAX_SVG_DEPTH - 2, closed))).toBe(true);
    expect(isCleanSvg(nested(MAX_SVG_DEPTH - 1))).toBe(false);
    expect(isCleanSvg(nested(MAX_SVG_DEPTH - 1, closed))).toBe(false);
    expect(isCleanSvg(nested(20_000))).toBe(false);
    // Many shapes side by side, closed or self-closing, nest no deeper.
    expect(isCleanSvg(svg('<g><rect width="1" height="1"/></g>'.repeat(5_000)))).toBe(true);
    // A closing tag for an element that isn't open closes nothing, as the parser reads it.
    expect(isCleanSvg(svg(`${"<g></rect>".repeat(300)}${"</g>".repeat(300)}`))).toBe(false);
  });
});

describe("media changes a server refuses", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  it("are files the site can't use by the name they're saved under, and SVGs that aren't clean", () => {
    expect(
      unsafeMediaChanges([
        { path: "public/media/page.html", bytes: bytes("<script>x</script>") },
        { path: "public/media/a.Svg", content: svg("<script>x</script>") },
        { path: "public/media/b.svg", bytes: bytes(svg('<rect width="4" height="4"/>')) },
        { path: "public/media/photo.jpg", bytes: bytes("jpeg") },
        { path: "public/media/old.html", delete: true },
        { path: "content/pages/x.html.json", content: "{}" },
      ]),
    ).toEqual(["public/media/page.html", "public/media/a.Svg"]);
  });

  it("are SVGs whose bytes aren't UTF-8, which is how the check reads them", () => {
    const [start = "", end = ""] = svg("<text>Hi</text>").split("Hi");
    const latin = new Uint8Array([...bytes(start), 0xe9, ...bytes(end)]);
    expect(
      unsafeMediaChanges([
        { path: "public/media/latin.svg", bytes: latin },
        { path: "public/media/marked.svg", bytes: new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(svg("<g/>"))]) },
      ]),
    ).toEqual(["public/media/latin.svg"]);
  });

  it("are files that start as a page does, which a host typing files by what they hold would open as one", () => {
    expect(
      unsafeMediaChanges([
        { path: "public/media/notes.txt", bytes: bytes("<html><script>x()</script>") },
        { path: "public/media/talk.vtt", content: "\ufeff <!-- --><script>x()</script>" },
        { path: "public/media/readme.txt", content: "Notes: <b>bold</b>" },
        { path: "public/media/talk2.vtt", content: "WEBVTT\n\n00:00.000 --> 00:01.000\n<b>Hi</b>" },
      ]),
    ).toEqual(["public/media/notes.txt", "public/media/talk.vtt"]);
  });
});

describe("cssWithoutOutsideAddresses", () => {
  it("goes on until what it takes out can't join into more, and leaves out CSS it can't finish cleaning", () => {
    expect(cssWithoutOutsideAddresses('@im@import "a.css";port "https://tracker.example/c.css";.a{fill:red}')).toBe(
      ".a{fill:red}",
    );
    expect(cssWithoutOutsideAddresses("ur@import x;l(https://tracker.example/a.png)")).toBe("none");
    expect(cssWithoutOutsideAddresses(".a{background:url(https://tracker.example/a.png")).toBe(undefined);
    expect(cssWithoutOutsideAddresses(".a{fill:url(#g)}.b{background:url(https://tracker.example/b.png)}")).toBe(
      ".a{fill:url(#g)}.b{background:none}",
    );
  });

  it("keeps a quoted address of the site's own with spaces and parentheses, as CSS allows", () => {
    const css = 'rect{fill:url("/media/palette (1).svg#paint")}';
    expect(cssWithoutOutsideAddresses(css)).toBe(css);
    expect(isCleanSvg(svg(`<style>${css}</style><rect width="4" height="4"/>`))).toBe(true);
    // Unquoted, a space ends it, so it's taken out.
    expect(cssWithoutOutsideAddresses("rect{fill:url(/media/palette (1).svg)}")).not.toContain("palette");
  });

  it("keeps a quoted picture in the file, whose ; is its type's, but never one with anything else in it", () => {
    const css = "rect{fill:url(\"data:image/png;base64,iVBORw0KGgo=\")}text{fill:url('data:image/svg+xml;utf8,x')}";
    const pictures =
      "rect{fill:url(\"data:image/png;base64,iVBORw0KGgo=\")}g{fill:url('data:image/webp;charset=utf-8;base64,AA')}";
    expect(cssWithoutOutsideAddresses(pictures)).toBe(pictures);
    expect(isCleanSvg(svg(`<style>${pictures}</style><rect width="4" height="4"/>`))).toBe(true);
    // SVG pictures aren't among the kinds a file may load, quoted or not.
    expect(cssWithoutOutsideAddresses(css)).not.toContain("svg+xml");
    for (const spanning of [
      'a{content:"url(data:image/png;";background:url(https://tracker.example/x);content:")"}',
      'a{background:url("data:image/png;base64,AA;}b{background:url(https://tracker.example/x)}")}',
      'a{background:url("data:image/png;base64,AA" ) url(https://tracker.example/x)}',
    ]) {
      expect(cssWithoutOutsideAddresses(spanning) ?? "").not.toContain("tracker.example");
    }
  });

  it("never keeps another site's address that a url( in a comment or a string runs on to", () => {
    for (const css of [
      "/* url(# */ rect { fill: url(https://tracker.example/x.svg#g); }",
      'text { content: "url(#"; background: url(https://tracker.example/t.png); }',
      "/* url(a */ rect { fill: url(//tracker.example/x.png); }",
      // A quoted match that runs out of a string into the CSS after it.
      'a{content:"url("}b{background:url(https://tracker.example/x)}c{d:")"}',
      'a{content:"url(" url(https://tracker.example/x) ")"}',
      'a{content:"url(";background:url(https://tracker.example/x);content:")"}',
    ]) {
      const cleaned = cssWithoutOutsideAddresses(css);
      expect(cleaned ?? "", css).not.toContain("tracker.example");
      expect(isCleanSvg(svg(`<style>${css}</style><rect width="4" height="4"/>`)), css).toBe(false);
    }
  });
});

it("leaves out CSS that would need cleaning again and again", () => {
  expect(cssWithoutOutsideAddresses(`${"@im".repeat(8)}@import;${"port;".repeat(8)}.a{fill:red}`)).toBe(undefined);
});
