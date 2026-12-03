/**
 * Answers Google Fonts' addresses in the end-to-end tests' servers and the builds they run, which
 * `playwright.config.ts` loads into each of their Node processes with `NODE_OPTIONS`, so no test depends on
 * reaching Google: a build that couldn't would leave its pages loading fonts from Google rather than its own copy.
 * The stylesheet names a file for each family and weight it's asked for, as Google's does for a browser that takes
 * woff2, and every file is the same subset of Inter (`packages/core/test/fonts/inter-sample.woff2`, under the SIL
 * Open Font License beside it). Browsers in the tests still ask Google themselves, where pages name it.
 */
import { readFileSync } from "node:fs";

const FONT = readFileSync(new URL("../../packages/core/test/fonts/inter-sample.woff2", import.meta.url));
const FILES = "https://fonts.gstatic.com/s/fake/";

/** A family's name as a path segment, as Google's addresses have it. */
function slug(family) {
  return family.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** The stylesheet for `css2?family=Name:wght@400;700&…`, one latin `@font-face` for each family and weight. */
function stylesheet(url) {
  const faces = url.searchParams.getAll("family").flatMap((value) => {
    const [name = "", axes = ""] = value.split(":");
    const family = name.replace(/\+/g, " ");
    const weights = /wght@([\d;.]+)/.exec(axes)?.[1].split(";") ?? ["400"];
    return weights.map((weight) =>
      [
        "/* latin */",
        "@font-face {",
        `  font-family: '${family}';`,
        "  font-style: normal;",
        `  font-weight: ${weight};`,
        `  font-display: ${url.searchParams.get("display") ?? "auto"};`,
        `  src: url(${FILES}${slug(family)}/${weight}.woff2) format('woff2');`,
        "  unicode-range: U+0000-00FF;",
        "}",
      ].join("\n"),
    );
  });
  return new Response(`${faces.join("\n")}\n`, { headers: { "content-type": "text/css; charset=utf-8" } });
}

const fetchFromNetwork = globalThis.fetch;

globalThis.fetch = async function fetch(input, init) {
  const address = input instanceof Request ? input.url : String(input);
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (url?.protocol === "https:" && url.hostname === "fonts.googleapis.com") return stylesheet(url);
  if (url?.protocol === "https:" && url.hostname === "fonts.gstatic.com") {
    return new Response(FONT, { headers: { "content-type": "font/woff2" } });
  }
  return fetchFromNetwork(input, init);
};
