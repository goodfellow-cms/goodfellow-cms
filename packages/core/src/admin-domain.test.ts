import { describe, expect, it } from "vitest";
import {
  adminAddressProblem,
  adminGuard,
  adminOrigin,
  CACHED_FOLDERS,
  cloudflareAdminHeaders,
  cloudflareSiteHeaders,
  configAdmin,
  netlifySiteHeaders,
  pageFileKind,
  SITE_HEADERS_MARK,
  siteGuard,
  startsAsMarkup,
  startsWithGuard,
  typedByContent,
  vercelAdminHeaders,
  vercelAdminRedirects,
  vercelHeaders,
  vercelSiteHeaders,
  withAdminConfig,
  withGuard,
  withVercelAdminAddress,
} from "./admin-domain.js";
import { FONTS_DIR } from "./fonts.js";
import { MINISEARCH_ASSETS_DIR } from "./search.js";

const admin = { url: "https://admin.example.org" };
const script = siteGuard("https://admin.example.org", "https://example.org");

describe("admin addresses", () => {
  it("takes https:// addresses of their own only", () => {
    expect(adminOrigin(admin)).toBe("https://admin.example.org");
    expect(adminOrigin({ url: "https://admin.example.org/" })).toBe("https://admin.example.org");
    expect(adminOrigin({ url: "http://admin.example.org" })).toBeUndefined();
    expect(adminOrigin({ url: "http://localhost:4411" })).toBe("http://localhost:4411");
    expect(adminOrigin({ url: "https://example.org/admin" })).toBeUndefined();
    expect(adminOrigin({ url: "not an address" })).toBeUndefined();
    expect(adminAddressProblem(admin, "https://example.org/")).toBeUndefined();
    expect(adminAddressProblem({ url: "https://example.org" }, "https://example.org/site/")).toBe("same-as-site");
    expect(adminAddressProblem({ url: "http://admin.example.org" }, undefined)).toBe("invalid");
  });

  it("knows which files browsers open as pages", () => {
    expect(pageFileKind("about/index.html")).toBe("html");
    expect(pageFileKind("media/logo.SVG")).toBe("svg");
    expect(pageFileKind("feeds/news.rss")).toBe("xml");
    expect(pageFileKind("sitemap.xml")).toBe("xml");
    expect(pageFileKind("assets/site.js")).toBeUndefined();
    expect(pageFileKind("media/photo.jpg")).toBeUndefined();
    expect(pageFileKind("CNAME")).toBeUndefined();
    // Only the table's own extensions, never what every object has.
    expect(pageFileKind("media/x.constructor")).toBeUndefined();
    expect(pageFileKind("media/x.__proto__")).toBeUndefined();
    expect(pageFileKind("media/x.toString")).toBeUndefined();
    expect(pageFileKind("schema.xsd")).toBe("xml");
  });

  it("knows a file that starts as a page does, as a host typing it by what it holds would take it", () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    for (const start of [
      "<html>",
      "  <script>",
      "\ufeff<p>",
      "<!--x-->",
      "<?xml version='1.0'?>",
      "\n</x>",
      "<A HREF=x>",
      // XML's names start with more than HTML's: "_", ":", and letters outside ASCII.
      '<_x><script xmlns="http://www.w3.org/1999/xhtml">alert(1)</script></_x>',
      "<él/>",
      "<中/>",
      "<:x/>",
      // Any other "<" too, since what could follow it isn't worth guessing.
      "< not a tag",
      "<3",
    ]) {
      expect(startsAsMarkup(start), start).toBe(true);
      expect(startsAsMarkup(bytes(start)), start).toBe(true);
    }
    // Whitespace to the end of what's read could hide a tag after it.
    expect(startsAsMarkup(`${" ".repeat(1024)}<script>`)).toBe(true);
    expect(startsAsMarkup(bytes(`\ufeff${"\n".repeat(1100)}<html>`))).toBe(true);
    // And a "<" that ends it.
    expect(startsAsMarkup(`${" ".repeat(1023)}<svg>`)).toBe(true);
    expect(startsAsMarkup(bytes(`${" ".repeat(1023)}<svg>`))).toBe(true);
    expect(startsAsMarkup(bytes(`\ufeff${" ".repeat(1020)}<svg>`))).toBe(true);
    expect(pageFileKind("chrome/bindings.xbl")).toBe("xml");
    for (const start of ["", "   ", "WEBVTT", "a,b,c", '{"x":1}', "x <html>", "\u00e9<x>"]) {
      expect(startsAsMarkup(start), start).toBe(false);
      expect(startsAsMarkup(bytes(start)), start).toBe(false);
    }
    expect(typedByContent("media/notes.txt")).toBe(true);
    expect(typedByContent("CNAME")).toBe(true);
    expect(typedByContent("assets/app.JS")).toBe(false);
  });

  it("knows markup in UTF-16 and UTF-32, with a byte order mark or without one, as browsers read XML", () => {
    const utf16 = (text: string, little: boolean, mark: boolean) => {
      const units = [...(mark ? "\ufeff" : ""), ...text].map((char) => char.charCodeAt(0));
      return new Uint8Array(units.flatMap((unit) => (little ? [unit & 255, unit >> 8] : [unit >> 8, unit & 255])));
    };
    const utf32 = (text: string, little: boolean, mark: boolean) => {
      const points = [...(mark ? "\ufeff" : ""), ...text].map((char) => char.codePointAt(0) ?? 0);
      return new Uint8Array(
        points.flatMap((point) => {
          const be = [point >>> 24, (point >>> 16) & 255, (point >>> 8) & 255, point & 255];
          return little ? be.reverse() : be;
        }),
      );
    };
    const page = '<?xml version="1.0" encoding="UTF-16"?><a/>';
    for (const encode of [utf16, utf32]) {
      for (const little of [true, false]) {
        for (const mark of [true, false]) {
          const name = `${encode.name} ${little ? "LE" : "BE"}${mark ? " with a mark" : ""}`;
          expect(startsAsMarkup(encode(page, little, mark)), name).toBe(true);
          expect(startsAsMarkup(encode("  <html>", little, mark)), name).toBe(true);
          expect(startsAsMarkup(encode("<_x/>", little, mark)), name).toBe(true);
          expect(startsAsMarkup(encode("<\u00e9l/>", little, mark)), name).toBe(true);
          expect(startsAsMarkup(encode("plain text, then <b>", little, mark)), name).toBe(false);
          // A "<" that ends the 1,024 bytes read.
          const width = encode === utf16 ? 2 : 4;
          const spaces = " ".repeat(1024 / width - 1 - (mark ? 1 : 0));
          expect(startsAsMarkup(encode(`${spaces}<svg>`, little, mark)), `${name} at the end`).toBe(true);
        }
      }
    }
    // A picture's first bytes stay a picture's.
    expect(startsAsMarkup(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(false);
    expect(startsAsMarkup(new Uint8Array([0x42, 0x4d, 0x3c, 0x00, 0x00, 0x00]))).toBe(false);
  });
});

describe("guards", () => {
  it("puts the guard first in a page's head", () => {
    const html =
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><script async src="/x.js"></script></head>';
    const guarded = withGuard(html, "html", script) ?? "";
    expect(guarded.startsWith('<!DOCTYPE html><html lang="en"><head><script data-goodfellow-guard>')).toBe(true);
    expect(startsWithGuard(guarded, "html")).toBe(true);
    expect(withGuard(guarded, "html", script)).toBe(guarded);
    expect(startsWithGuard(html, "html")).toBe(false);
  });

  it("puts it in pages without a head, such as redirect pages", () => {
    const guarded = withGuard('<!doctype html><meta http-equiv="refresh" content="0;url=/new">', "html", script) ?? "";
    expect(guarded.startsWith("<!doctype html><script data-goodfellow-guard>")).toBe(true);
    expect(startsWithGuard(guarded, "html")).toBe(true);
  });

  it("refuses pages with anything that could run before it", () => {
    const after = `<script data-goodfellow-guard>${script}</script>`;
    expect(startsWithGuard(`<html><head><script>steal()</script>${after}`, "html")).toBe(false);
    expect(startsWithGuard(`<html onload="steal()"><head>${after}`, "html")).toBe(false);
    expect(startsWithGuard(`<html><head><iframe src="/x"></iframe>${after}`, "html")).toBe(false);
    expect(startsWithGuard(`<!-- note --><html lang="en"><head>${after}`, "html")).toBe(true);
    expect(startsWithGuard(`<!----><html><head>${after}`, "html")).toBe(true);
  });

  it("refuses comments that browsers end sooner than they seem to end", () => {
    const after = `<script data-goodfellow-guard>${script}</script>`;
    // Each of these ends the comment at once, so the script after it runs before the guard.
    // Any attribute names <html> has, with either quotes.
    expect(startsWithGuard(`<!doctype html><html lang="en" data-v1='x' class="a_b"><head>${after}`, "html")).toBe(true);
    expect(startsWithGuard(`<html data-x="<img src=x onerror=steal()>"><head>${after}`, "html")).toBe(false);
    // Unquoted values, as minifiers write them, but never markup or a handler.
    expect(startsWithGuard(`<!doctype html><html lang=en dir = ltr><head>${after}`, "html")).toBe(true);
    expect(startsWithGuard(`<html lang=en onload=steal()><head>${after}`, "html")).toBe(false);
    expect(startsWithGuard(`<html lang=<script>><head>${after}`, "html")).toBe(false);
    for (const opening of ["<!-->", "<!--->", "<!-- a --!>"]) {
      expect(startsWithGuard(`${opening}<script>steal()</script>--><html><head>${after}`, "html")).toBe(false);
    }
  });

  it("puts the guard just inside an SVG's or XML file's root element", () => {
    const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect/></svg>';
    const guardedSvg = withGuard(svg, "svg", script) ?? "";
    expect(guardedSvg).toContain(
      'viewBox="0 0 1 1"><script xmlns="http://www.w3.org/2000/svg" data-goodfellow-guard=""><![CDATA[',
    );
    expect(startsWithGuard(guardedSvg, "svg")).toBe(true);
    // Guards from before the namespace was written still count inside an unprefixed <svg>.
    expect(startsWithGuard(guardedSvg.replace(' xmlns="http://www.w3.org/2000/svg" data-', " data-"), "svg")).toBe(
      true,
    );

    // A root with a prefix leaves no default namespace, so the guard names SVG's itself.
    const prefixed = '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:rect/></svg:svg>';
    const guardedPrefixed = withGuard(prefixed, "svg", script) ?? "";
    expect(guardedPrefixed).toContain(
      '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><script xmlns="http://www.w3.org/2000/svg" ',
    );
    expect(startsWithGuard(guardedPrefixed, "svg")).toBe(true);
    expect(startsWithGuard(guardedPrefixed.replace(' xmlns="http://www.w3.org/2000/svg" data-', " data-"), "svg")).toBe(
      false,
    );

    // An empty root element is opened and closed around the guard.
    const empty = withGuard('<svg xmlns="http://www.w3.org/2000/svg" width="1"/>', "svg", script) ?? "";
    expect(empty).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1"><script [\s\S]*<\/script><\/svg>$/);
    expect(startsWithGuard(empty, "svg")).toBe(true);

    const rss = '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel/></rss>';
    const guardedRss = withGuard(rss, "xml", script) ?? "";
    expect(guardedRss).toContain(
      '<rss version="2.0"><script xmlns="http://www.w3.org/1999/xhtml" data-goodfellow-guard=""><![CDATA[',
    );
    expect(startsWithGuard(guardedRss, "xml")).toBe(true);
  });

  it("refuses SVGs whose root has an event handler, and XML with a stylesheet", () => {
    const svg = withGuard('<svg xmlns="http://www.w3.org/2000/svg" onload="steal()"></svg>', "svg", script) ?? "";
    expect(startsWithGuard(svg, "svg")).toBe(false);
    const xml = withGuard('<?xml-stylesheet href="x.xsl" type="text/xsl"?><feed/>', "xml", script) ?? "";
    expect(startsWithGuard(xml, "xml")).toBe(false);
    expect(withGuard("", "html", script)).toBeUndefined();
    expect(withGuard("\u001f\u008b binary", "svg", script)).toBeUndefined();
  });

  it("writes scripts with nothing XML can't hold", () => {
    for (const guard of [script, adminGuard({ ...admin, checked: true })]) {
      expect(guard).not.toMatch(/[<&]|\]\]>/);
    }
  });
});

describe("host rules", () => {
  it("sandboxes every page at the admin address but the admin panel's, on Cloudflare Pages", () => {
    expect(cloudflareAdminHeaders(admin)).toBe(
      [
        "https://admin.example.org/*",
        "  Content-Security-Policy: sandbox",
        "",
        "https://admin.example.org/admin",
        "  ! Content-Security-Policy",
        "  Cross-Origin-Opener-Policy: same-origin",
        "  Content-Security-Policy: frame-ancestors 'none'",
        "  Origin-Agent-Cluster: ?1",
        "",
        "https://admin.example.org/admin/*",
        "  ! Content-Security-Policy",
        "  Cross-Origin-Opener-Policy: same-origin",
        "  Content-Security-Policy: frame-ancestors 'none'",
        "  Origin-Agent-Cluster: ?1",
        "",
        "https://admin.example.org/admin/editor/*",
        "  ! Content-Security-Policy",
        "  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'",
        "  Origin-Agent-Cluster: ?1",
        "",
        // The editor's page where a Next.js export without trailing slashes writes it.
        "https://admin.example.org/admin/editor",
        "  ! Content-Security-Policy",
        "  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'",
        "  Origin-Agent-Cluster: ?1",
        "",
        "https://admin.example.org/admin/editor.html",
        "  ! Content-Security-Policy",
        "  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'",
        "  Origin-Agent-Cluster: ?1",
        "",
        "https://admin.example.org/admin/plugins/*",
        "  ! Content-Security-Policy",
        "  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'",
        "  Origin-Agent-Cluster: ?1",
        "",
      ].join("\n"),
    );
  });

  it("does the same on Vercel, for the admin address's host only", () => {
    const rules = vercelAdminHeaders(admin, "/site/");
    expect(rules.map((rule) => rule.source)).toEqual([
      "/site/((?!admin/|admin$|admin\\.html$).*)",
      "/site/admin",
      "/site/admin.html",
      "/site/admin/((?!editor/|editor$|editor\\.html$|plugins/).*)",
      "/site/admin/editor/:path*",
      "/site/admin/editor.html",
      "/site/admin/plugins/:path*",
    ]);
    expect(rules.every((rule) => rule.has?.[0]?.value === "admin.example.org")).toBe(true);
    // A later rule's header takes an earlier one's place on Vercel, so each keeps the site's own policy.
    expect(rules[0]?.headers).toEqual([
      { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; sandbox" },
    ]);
    expect(new RegExp(`^${rules[0]?.source}$`).test("/site/admin.html")).toBe(false);
  });

  it("sends pages opened at the wrong address where the guards would, on Vercel", () => {
    const opened = { type: "header", key: "sec-fetch-dest", value: "document" };
    // Until the address is checked, the admin panel works at the Site address, so only site pages move.
    expect(vercelAdminRedirects(admin, "https://example.org/site/", "/site/")).toEqual([
      {
        source: "/site/:path((?!admin/|admin$).*)",
        has: [{ type: "host", value: "admin.example.org" }, opened],
        destination: "https://example.org/site/:path",
        permanent: false,
      },
    ]);
    const rules = vercelAdminRedirects({ ...admin, checked: true }, "https://example.org");
    expect(rules.map(({ source, destination }) => [source, destination])).toEqual([
      ["/:path((?!admin/|admin$).*)", "https://example.org/:path"],
      ["/admin", "https://admin.example.org/admin/"],
      ["/admin/:path((?!editor/|editor$|editor\\.html$|plugins/).*)", "https://admin.example.org/admin/:path"],
    ]);
    // Only from the Site address, so a copy at an address of its own keeps its admin panel.
    expect(rules[1]?.has).toEqual([{ type: "host", value: "example.org" }, opened]);
    // Without a Site address, or with an address that can't be one, there's nowhere to send anyone.
    expect(vercelAdminRedirects(admin, undefined)).toEqual([]);
    expect(vercelAdminRedirects({ url: "https://example.org" }, "https://example.org")).toEqual([]);
    expect(vercelAdminRedirects({ url: "http://admin.example.org" }, "https://example.org")).toEqual([]);
  });

  it("writes the admin address into a content repository's vercel.ts", () => {
    const source = "  redirects: [...adminRedirects(undefined), ...redirects()],\n";
    expect(withVercelAdminAddress(source, { ...admin, checked: true })).toBe(
      '  redirects: [...adminRedirects({"url":"https://admin.example.org","checked":true}), ...redirects()],\n',
    );
    expect(withVercelAdminAddress(withVercelAdminAddress(source, admin) ?? "", undefined)).toBe(source);
    expect(withVercelAdminAddress("  redirects: redirects(),\n", admin)).toBeUndefined();
  });

  it("gives every site's files safe headers, sandboxes its SVGs, and keeps its admin panel from being framed", () => {
    const rules = cloudflareSiteHeaders("/site/");
    expect(rules.startsWith(`${SITE_HEADERS_MARK}\n/site/*\n  X-Content-Type-Options: nosniff\n`)).toBe(true);
    expect(rules).toContain("/site/media/*.svg\n  Content-Security-Policy: sandbox\n");
    expect(rules).toContain("/site/media/*.SVG\n  Content-Security-Policy: sandbox\n");
    // Browsers open x.Svg as an SVG too.
    expect(rules).toContain("/site/media/*.sVg\n  Content-Security-Policy: sandbox\n");
    expect(rules).toContain(
      "/site/admin/*\n  Cross-Origin-Opener-Policy: same-origin\n  Content-Security-Policy: frame-ancestors 'none'\n",
    );
    // The frames' paths are under the admin panel's too, whose headers Cloudflare would join with theirs.
    expect(rules).toContain(
      "/site/admin/editor/*\n  ! Content-Security-Policy\n  ! Cross-Origin-Opener-Policy\n  ! Origin-Agent-Cluster\n  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'\n",
    );
    // `/admin` itself and the editor's page where a Next.js export without trailing slashes writes them.
    expect(rules).toContain("/site/admin\n  Cross-Origin-Opener-Policy: same-origin\n");
    for (const page of ["/site/admin/editor\n", "/site/admin/editor.html\n"]) {
      expect(rules).toContain(
        `${page}  ! Content-Security-Policy\n  ! Cross-Origin-Opener-Policy\n  ! Origin-Agent-Cluster\n  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'\n`,
      );
    }
    // A token broker frames the admin panel, and so is above its frames too, which frame-ancestors checks.
    const framed = cloudflareSiteHeaders("/", { broker: "https://signin.example.org" });
    expect(framed).toContain("frame-ancestors https://signin.example.org");
    for (const page of ["/admin/editor/*\n", "/admin/editor\n", "/admin/editor.html\n"]) {
      expect(framed).toContain(
        `${page}  ! Content-Security-Policy\n  ! Cross-Origin-Opener-Policy\n  ! Origin-Agent-Cluster\n  Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self' https://signin.example.org\n`,
      );
    }
    for (const rules of [
      netlifySiteHeaders("/", { broker: "https://signin.example.org" }),
      cloudflareAdminHeaders(admin, "/", "https://signin.example.org"),
      JSON.stringify(vercelHeaders({ admin, broker: "https://signin.example.org" })),
    ]) {
      expect(rules).toContain("sandbox allow-scripts; frame-ancestors 'self' https://signin.example.org");
      expect(rules).not.toContain("frame-ancestors 'self'\n");
    }
    // An admin address's own rules cover the admin panel there.
    const withAdmin = cloudflareSiteHeaders("/", { admin });
    expect(withAdmin).toContain("/media/*.svg");
    expect(withAdmin).not.toContain("/admin/");
  });

  it("keeps files named by their content a year, and nothing else", () => {
    const immutable = "  Cache-Control: public, max-age=31536000, immutable\n";
    const rules = cloudflareSiteHeaders("/site/");
    expect(rules).toContain(`/site/assets/*\n${immutable}`);
    expect(rules).toContain(`/site/_next/static/*\n${immutable}`);
    expect(rules).toContain(`/site/fonts/google/*\n${immutable}`);
    // MiniSearch's index and module, named by their hash, for the website and for apps.
    expect(rules).toContain(`/site/minisearch/assets/*\n${immutable}`);
    expect(rules).toContain(`/site/api/search/*\n${immutable}`);
    expect(rules.match(/Cache-Control/g)).toHaveLength(5);
    expect(CACHED_FOLDERS).toContain(`${MINISEARCH_ASSETS_DIR}/`);
    // The folder builds copy Google Fonts into, written out in this file.
    expect(CACHED_FOLDERS).toContain(`${FONTS_DIR}/`);
    // A build leaves out folders it finds files not named by their content in.
    expect(cloudflareSiteHeaders("/", { cached: ["fonts/google/"] }).match(/Cache-Control/g)).toHaveLength(1);
    // Vercel caches Next.js's own files itself, and assets/ only where the starters' vercel.ts asks.
    const cached = (rules: ReturnType<typeof vercelHeaders>) =>
      rules.filter((rule) => rule.headers.some((header) => header.key === "Cache-Control")).map((rule) => rule.source);
    expect(cached(vercelHeaders({ base: "/site/" }))).toEqual([
      "/site/fonts/google/(.*)",
      "/site/minisearch/assets/(.*)",
      "/site/api/search/([^/]+\\.[0-9a-f]{16}\\.json)",
    ]);
    expect(cached(vercelHeaders({ assets: true }))).toEqual([
      "/fonts/google/(.*)",
      "/minisearch/assets/(.*)",
      "/api/search/([^/]+\\.[0-9a-f]{16}\\.json)",
      "/assets/(.*)",
    ]);
    // Next.js sends them for a full-stack site's own routes too, so only the index files, by their hashed names.
    const search = vercelHeaders().find((rule) => rule.source.startsWith("/api/search/"))?.source ?? "";
    expect(new RegExp(`^${search}$`).test("/api/search/en.3f2a9c01b4d7e6f0.json")).toBe(true);
    expect(new RegExp(`^${search}$`).test("/api/search/pages.3f2a9c01b4d7e6f0.json")).toBe(true);
    expect(new RegExp(`^${search}$`).test("/api/search/results")).toBe(false);
    expect(new RegExp(`^${search}$`).test("/api/search/q/en.3f2a9c01b4d7e6f0.json")).toBe(false);
  });

  it("does the same on Vercel, then adds an admin address's rules", () => {
    expect(vercelHeaders().map((rule) => rule.source)).toEqual([
      "/(.*)",
      "/media/(.*)\\.([sS][vV][gG])",
      "/fonts/google/(.*)",
      "/minisearch/assets/(.*)",
      "/api/search/([^/]+\\.[0-9a-f]{16}\\.json)",
      "/admin",
      "/admin.html",
      "/admin/((?!editor/|editor$|editor\\.html$|plugins/).*)",
      "/admin/editor/:path*",
      "/admin/editor.html",
      "/admin/plugins/:path*",
    ]);
    expect(vercelHeaders().every((rule) => rule.has === undefined)).toBe(true);
    expect(vercelHeaders({ base: "/site/" })[1]?.source).toBe("/site/media/(.*)\\.([sS][vV][gG])");
    expect(vercelHeaders({ admin })).toEqual([...vercelSiteHeaders("/", { admin }), ...vercelAdminHeaders(admin)]);
    // The admin panel's rules hold at the Site address too, where it opens until the admin address is checked.
    expect(vercelSiteHeaders("/", { admin })).toEqual(vercelSiteHeaders("/"));
    // Every policy keeps the site's own, since Vercel sends only the last rule's.
    const policies = vercelHeaders({ admin }).flatMap((rule) =>
      rule.headers.filter((header) => header.key === "Content-Security-Policy").map((header) => header.value),
    );
    expect(policies.every((policy) => policy.startsWith("object-src 'none'; base-uri 'self'"))).toBe(true);
    expect(policies).toContain("object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    expect(policies).toContain("object-src 'none'; base-uri 'self'; sandbox allow-scripts; frame-ancestors 'self'");
  });
});

describe("the config's admin line", () => {
  const config = 'export default defineConfig({\n  blocks,\n  // backend: github({ repo: "a/b" }),\n});\n';

  it("adds, changes, and removes it", () => {
    const added = withAdminConfig(config, admin) ?? "";
    expect(added).toBe(
      'export default defineConfig({\n  admin: { url: "https://admin.example.org" },\n  blocks,\n  // backend: github({ repo: "a/b" }),\n});\n',
    );
    expect(configAdmin(added)).toEqual(admin);
    const checked = withAdminConfig(added, { ...admin, checked: true }) ?? "";
    expect(checked).toContain('  admin: { url: "https://admin.example.org", checked: true },\n  blocks,');
    expect(configAdmin(checked)).toEqual({ ...admin, checked: true });
    expect(withAdminConfig(checked, undefined)).toBe(config);
    expect(configAdmin(config)).toBeUndefined();
    expect(withAdminConfig("export default {};\n", admin)).toBeUndefined();
  });
});
