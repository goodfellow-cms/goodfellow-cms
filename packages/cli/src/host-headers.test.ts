import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflareAdminHeaders, cloudflareSiteHeaders } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { headersFor, readHeaderRules, staysInside } from "./host-headers.js";

const headers = (text: string, path: string) => Object.fromEntries(headersFor(readHeaderRules(text), path));

describe("_headers rules", () => {
  const site = cloudflareSiteHeaders("/");

  it("gives every file the site's headers, and the media library's SVGs a sandbox too", () => {
    expect(headers(site, "/about/")).toMatchObject({
      "x-content-type-options": ["nosniff"],
      "content-security-policy": ["object-src 'none'; base-uri 'self'"],
    });
    expect(headers(site, "/media/logo.SVG")["content-security-policy"]).toEqual([
      "object-src 'none'; base-uri 'self'",
      "sandbox",
    ]);
  });

  it("keeps the admin panel from other sites' frames, and takes its headers away from its frames'", () => {
    expect(headers(site, "/admin/")).toMatchObject({
      "content-security-policy": ["object-src 'none'; base-uri 'self'", "frame-ancestors 'none'"],
      "cross-origin-opener-policy": ["same-origin"],
    });
    const frame = headers(site, "/admin/editor/index.html");
    expect(frame["content-security-policy"]).toEqual(["sandbox allow-scripts; frame-ancestors 'self'"]);
    expect(frame["cross-origin-opener-policy"]).toBeUndefined();
  });

  it("matches a placeholder to one part of the path, and leaves out rules for another host", () => {
    const text = `/news/:slug\n  X-One: 1\n${cloudflareAdminHeaders({ url: "https://admin.example.org" })}`;
    expect(headers(text, "/news/hello")).toEqual({ "x-one": ["1"] });
    expect(headers(text, "/news/hello/there")).toEqual({});
    expect(headers(text, "/about/")).toEqual({});
  });
});

describe("staysInside", () => {
  it("follows links: none out of the folder, while the folder itself may be one", async () => {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-inside-"));
    try {
      await mkdir(join(root, "real"));
      await writeFile(join(root, "real", "photo.jpg"), "photo");
      await writeFile(join(root, "secret.env"), "TOKEN=1");
      await symlink(join(root, "secret.env"), join(root, "real", "secret.jpg"));
      await symlink(join(root, "real"), join(root, "media"));
      expect(await staysInside(join(root, "media"), join(root, "media", "photo.jpg"))).toBe(true);
      expect(await staysInside(join(root, "media"), join(root, "media", "secret.jpg"))).toBe(false);
      expect(await staysInside(join(root, "media"), join(root, "media", "missing.jpg"))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
