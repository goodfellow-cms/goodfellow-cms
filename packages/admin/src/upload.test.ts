// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { cleanSvg, copiesAsMedia, prepareStoredUpload, safeMediaChanges, UploadError } from "./upload.js";

const svg = (body: string, attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${attributes}>${body}</svg>`;

describe("cleanSvg", () => {
  it("keeps what a logo draws itself with", () => {
    const logo = svg(
      '<title>Saint Brigid\'s</title><defs><linearGradient id="g"><stop offset="0" stop-color="#123"/></linearGradient></defs>' +
        '<style>.a{fill:url(#g)}</style><circle class="a" cx="12" cy="12" r="10"/><use href="#g"/><use xlink:href="#g"/>' +
        '<a href="https://example.org/"><text x="2" y="20">Hi</text></a><image href="data:image/png;base64,AAAA"/>',
      ' viewBox="0 0 24 24"',
    );
    const cleaned = cleanSvg(logo) ?? "";
    for (const kept of [
      'viewBox="0 0 24 24"',
      "<title>",
      "<linearGradient",
      "<style>",
      "<circle",
      'href="#g"',
      'xlink:href="#g"',
      'href="https://example.org/"',
      "data:image/png",
    ]) {
      expect(cleaned).toContain(kept);
    }
  });

  it("removes scripts, whatever namespace prefix they're written with", () => {
    const cleaned = cleanSvg(
      svg(
        '<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script><script>alert(2)</script>' +
          '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject><set attributeName="x" to="1"/>' +
          '<x:iframe xmlns:x="http://www.w3.org/1999/xhtml" src="https://evil.example"/><rect/>',
      ),
    );
    expect(cleaned).toContain("<rect");
    expect(cleaned).not.toMatch(/script|alert|foreignObject|iframe|<set/i);
  });

  it("removes links to scripts, however they're spelled", () => {
    const cleaned = cleanSvg(
      svg(
        '<a href="java&#9;script:alert(1)"><rect/></a><a xlink:href=" JavaScript:alert(2)"><rect/></a>' +
          '<a href="java&#x0A;script:alert(3)"><rect/></a><a href="data:text/html,&lt;script&gt;alert(4)&lt;/script&gt;"><rect/></a>' +
          '<image href="data:image/svg+xml;base64,AAAA"/><circle onclick="alert(5)" ONLOAD="alert(6)"/>',
      ),
    );
    expect(cleaned).not.toMatch(/alert|href|onclick|onload/i);
    expect(cleaned?.match(/<rect/g)).toHaveLength(4);
  });

  it("removes animations that would set a link or a handler afterwards", () => {
    const cleaned = cleanSvg(
      svg(
        '<a><animate attributeName="href" values="#a;javascript:alert(1)"/><rect/></a>' +
          '<a><animate attributeName="xlink:href" to="https://example.org"/><rect/></a>' +
          '<a><animate xmlns:x="http://www.w3.org/1999/xlink" attributeName="x:href" to="https://example.org"/><rect/></a>' +
          '<rect><animate attributeName="onclick" to="x"/></rect>' +
          '<rect><animate attributeName="fill" values="red;java&#13;script:alert(2)"/></rect>' +
          '<rect><animate attributeName="opacity" values="0;1" dur="1s"/></rect>',
      ),
    );
    expect(cleaned).not.toMatch(/alert|href|onclick|javascript/i);
    expect(cleaned).toContain('attributeName="opacity"');
  });

  it("keeps what it loads as it draws to the file itself and the site, so opening it tells no one", () => {
    const cleaned =
      cleanSvg(
        svg(
          '<style>@import url("https://tracker.example/a.css");.a{fill:url(#g)}.b{background:url(https://tracker.example/b.png)}</style>' +
            '<image href="https://tracker.example/c.png"/><image href="//tracker.example/d.png"/><image href="/media/e.png"/>' +
            '<use xlink:href="https://tracker.example/f.svg#x"/><feImage href="https://tracker.example/g.png"/>' +
            '<rect style="fill:url(https://tracker.example/h.svg#p)"/><rect fill="url(#g)"/>' +
            '<a href="https://example.org/"><text>Visit</text></a>',
        ),
      ) ?? "";
    expect(cleaned).not.toContain("tracker.example");
    for (const kept of [".a{fill:url(#g)}", 'href="/media/e.png"', 'fill="url(#g)"', 'href="https://example.org/"']) {
      expect(cleaned).toContain(kept);
    }
    expect(cleanSvg(svg("<style>.a{background:\\75 rl(https://tracker.example/i.png)}</style><rect/>"))).not.toMatch(
      /<style|tracker/,
    );
  });

  it("removes processing instructions, comments, and attributes from other namespaces", () => {
    const cleaned = cleanSvg(
      `<?xml-stylesheet type="text/xsl" href="https://evil.example/page.xsl"?><!-- hi -->${svg(
        '<rect ev:event="click" xmlns:ev="http://www.w3.org/2001/xml-events"/><!-- there -->',
      )}`,
    );
    expect(cleaned).toContain("<rect");
    expect(cleaned).not.toMatch(/xml-stylesheet|evil|<!--|ev:event/);
  });

  it("refuses files that aren't SVGs", () => {
    expect(cleanSvg("<svg><rect>")).toBeUndefined();
    expect(cleanSvg('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>')).toBeUndefined();
    expect(cleanSvg("<svg><script>alert(1)</script></svg>")).toBeUndefined();
  });
});

describe("cleanSvg's addresses", () => {
  it("keeps what loads with the picture to the file itself and the site, however the address is spelled", () => {
    const cleaned =
      cleanSvg(
        svg(
          '<use href="/\\tracker.example/a.svg#x"/><use href="\\\\tracker.example/b.svg#x"/>' +
            '<rect fill="URL(https://tracker.example/c.svg#p)"/><rect fill="\\75 rl(https://tracker.example/d.png)"/>' +
            "<rect style=\"background:image-set('https://tracker.example/e.png' 1x)\"/>" +
            '<use href="/media/sprite.svg#icon"/><rect fill="url(#g)"/>',
        ),
      ) ?? "";
    expect(cleaned).not.toContain("tracker.example");
    expect(cleaned).toContain('href="/media/sprite.svg#icon"');
    expect(cleaned).toContain('fill="url(#g)"');
  });
});

describe("safeMediaChanges", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("refuses files in the media library that aren't a kind the site can use, by the name they're saved under", () => {
    expect(() => safeMediaChanges([{ path: "public/media/page.html", bytes: bytes("<script>x</script>") }])).toThrow(
      UploadError,
    );
    expect(() => safeMediaChanges([{ path: "public/media/notes.js", content: "alert(1)" }])).toThrow(UploadError);
  });

  it("refuses a document that starts as a page does, which a host typing it by what it holds would open as one", () => {
    expect(() =>
      safeMediaChanges([{ path: "public/media/notes.txt", bytes: bytes("<html><script>x()</script>") }]),
    ).toThrow(expect.objectContaining({ problem: "markup" }));
    expect(safeMediaChanges([{ path: "public/media/notes.txt", content: "Plain notes." }])).toHaveLength(1);
  });

  it("cleans every SVG saved there, whatever it was chosen as, and leaves other files alone", () => {
    const [logo, photo, page, gone] = safeMediaChanges([
      { path: "public/media/logo.svg", bytes: bytes(svg('<rect width="4" height="4"/><script>alert(1)</script>')) },
      { path: "public/media/photo.jpg", bytes: bytes("jpeg") },
      { path: "content/pages/about.json", content: "{}" },
      { path: "public/media/old.html", delete: true },
    ]);
    const text = new TextDecoder().decode((logo as { bytes: Uint8Array }).bytes);
    expect(text).toContain("<rect");
    expect(text).not.toContain("script");
    expect(photo).toEqual({ path: "public/media/photo.jpg", bytes: bytes("jpeg") });
    expect(page).toEqual({ path: "content/pages/about.json", content: "{}" });
    expect(gone).toEqual({ path: "public/media/old.html", delete: true });
  });

  it("keeps an SVG that's already safe as it was written, such as one put back from Version history", () => {
    const safe = { path: "public/media/placeholder.svg", bytes: bytes(`${svg('<rect width="4" height="4"/>')}\n`) };
    expect(safeMediaChanges([safe])).toEqual([safe]);
  });

  it("refuses an SVG that isn't one", () => {
    expect(() =>
      safeMediaChanges([{ path: "public/media/logo.svg", content: "<html><script>x</script></html>" }]),
    ).toThrow(UploadError);
  });
});

describe("copiesAsMedia", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("leaves out what publishing would refuse, so an import isn't stopped by one file", () => {
    expect(copiesAsMedia("public/media/photo.jpg", bytes("\xff\xd8 photo"))).toBe(true);
    expect(copiesAsMedia("public/media/notes.pdf", bytes("<html><script>x</script>"))).toBe(false);
    expect(copiesAsMedia("public/media/clip.mp4", bytes("  <!doctype html>"))).toBe(false);
    expect(copiesAsMedia("public/media/page.html", bytes("hello"))).toBe(false);
    expect(copiesAsMedia("public/media/huge.jpg", new Uint8Array(25 * 1024 * 1024 + 1))).toBe(false);
  });
});

describe("prepareStoredUpload", () => {
  it("refuses a file that starts as a page does, as the site's own media does", async () => {
    const page = new File(["\n  <html><script>alert(1)</script></html>"], "notes.pdf", { type: "application/pdf" });
    await expect(prepareStoredUpload(page, 1_000_000)).rejects.toMatchObject({ problem: "markup" });
    const pdf = new File(["%PDF-1.7\n"], "notes.pdf", { type: "application/pdf" });
    await expect(prepareStoredUpload(pdf, 1_000_000)).resolves.toMatchObject({ name: "notes.pdf" });
  });
});
