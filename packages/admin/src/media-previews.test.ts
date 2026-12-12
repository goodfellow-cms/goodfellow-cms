// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createMediaPreviews, showMediaInPreview } from "./media-previews.js";

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("showMediaInPreview", () => {
  const storage = {
    url: "https://media.example.org/site",
    files: { "/media/kept.jpg": { size: 1 } },
  };
  const previews = () =>
    createMediaPreviews({ readBytes: async () => undefined }, "/goodfellow-demo/", () => storage as never);

  it("shows media from the site's folder, from memory, and from storage, as the preview changes", async () => {
    const shown = previews();
    shown.remember("/media/new.png", new Uint8Array([1]));
    document.body.innerHTML = '<img src="/media/church.svg">';
    const stop = showMediaInPreview(document, shown);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<a href="/media/new.png">New</a><div style="background: url(/media/kept.jpg)"></div>',
    );
    await settled();
    expect(document.querySelector("img")?.getAttribute("src")).toBe("/goodfellow-demo/media/church.svg");
    expect(document.querySelector("img")?.getAttribute("data-gf-src")).toBe("/media/church.svg");
    expect(document.querySelector("a")?.getAttribute("href")).toMatch(/^blob:/);
    expect(document.querySelector("div")?.getAttribute("style")).toContain(
      "url(https://media.example.org/site/kept.jpg)",
    );
    stop();
  });

  it("leaves what's inside `keep` as it is, so text edited in place keeps content's addresses", async () => {
    document.body.innerHTML = "";
    const stop = showMediaInPreview(document, previews(), { keep: "[contenteditable]" });
    document.body.insertAdjacentHTML(
      "beforeend",
      '<p contenteditable="true"><a href="/media/file.pdf">A file</a></p><img src="/media/church.svg">',
    );
    await settled();
    expect(document.querySelector("a")?.getAttribute("href")).toBe("/media/file.pdf");
    expect(document.querySelector("img")?.getAttribute("src")).toBe("/goodfellow-demo/media/church.svg");
    stop();
  });
});

describe("createMediaPreviews' remembered files", () => {
  it("shows an SVG only as cleanSvg() leaves it, and none it can't read", () => {
    const previews = createMediaPreviews({ readBytes: async () => undefined }, "https://parish.example");
    const shown = new Map<string, string>();
    previews.onRemember((url, bytes) => shown.set(url, new TextDecoder().decode(bytes)));
    const encode = (text: string) => new TextEncoder().encode(text);
    previews.remember(
      "/media/logo.svg",
      encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="1"/></svg>'),
    );
    previews.remember("/media/broken.svg", encode("<html><script>alert(1)</script></html>"));
    expect(shown.get("/media/logo.svg")).toContain("circle");
    expect(shown.get("/media/logo.svg")).not.toContain("script");
    expect(shown.has("/media/broken.svg")).toBe(false);
    expect(previews.resolve("/media/broken.svg")).toBe("https://parish.example/media/broken.svg");
  });
});
