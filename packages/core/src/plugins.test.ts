import type { ComponentConfig } from "@puckeditor/core";
import { describe, expect, it } from "vitest";
import { defineConfig } from "./config.js";
import {
  definePlugin,
  describePlugin,
  isPluginFile,
  isPluginName,
  isPluginOrigin,
  isPluginReadPath,
  isPluginWritePath,
  PluginError,
  pluginFramePage,
  pluginFrameUrl,
  pluginId,
  pluginMayList,
  pluginMayUse,
  pluginPolicy,
  pluginProblems,
} from "./plugins.js";
import { parseSiteDescription } from "./site-description.js";

const block = { fields: {}, render: () => null } as unknown as ComponentConfig;

const storage = definePlugin({
  name: "goodfellow-plugin-storage",
  title: "Storage",
  version: "1.0.0",
  permissions: {
    connect: ["https://storage.example.com"],
    files: ["content/media.json", "public/media/"],
    secrets: ["STORAGE_KEY"],
    read: ["content/"],
    write: ["media/"],
  },
  blocks: { StorageGallery: block },
  categories: { storage: { title: "Storage", components: ["StorageGallery"] } },
  admin: "goodfellow-plugin-storage/admin",
  screens: [{ id: "settings", title: "Storage" }],
  build: [{ id: "upload", module: "goodfellow-plugin-storage/build", title: "Upload media" }],
  server: "goodfellow-plugin-storage/server",
});

describe("plugin names", () => {
  it("are goodfellow-plugin-<name>, scoped or not", () => {
    expect(isPluginName("goodfellow-plugin-s3")).toBe(true);
    expect(isPluginName("@acme/goodfellow-plugin-s3")).toBe(true);
    expect(isPluginName("s3-plugin")).toBe(false);
    expect(isPluginName("goodfellow-plugin-")).toBe(false);
    expect(pluginId("@acme/goodfellow-plugin-s3")).toBe("acme--goodfellow-plugin-s3");
  });
});

describe("a site's plugins", () => {
  it("add their blocks and categories to the config's own", () => {
    const config = defineConfig({
      blocks: { Heading: block },
      categories: { text: { components: ["Heading"] } },
      plugins: [storage],
    });
    expect(Object.keys(config.blocks)).toEqual(["Heading", "StorageGallery"]);
    expect(Object.keys(config.categories ?? {})).toEqual(["text", "storage"]);
  });

  it("stop the site from loading when a block's name is taken twice, or a plugin is named wrongly", () => {
    expect(() => defineConfig({ blocks: { StorageGallery: block }, plugins: [storage] })).toThrow(PluginError);
    const problems = pluginProblems([
      { ...storage, name: "storage-plugin", blocks: {} },
      { ...storage, blocks: {} },
      { ...storage, blocks: {} },
      { ...storage, blocks: {}, name: "goodfellow-plugin-other", title: " " },
    ]);
    expect(problems.map((problem) => problem.code)).toEqual(["bad-name", "duplicate", "no-title"]);
  });

  it("can't ask for what Goodfellow never gives", () => {
    const problems = pluginProblems([
      definePlugin({
        name: "goodfellow-plugin-greedy",
        title: "Greedy",
        permissions: {
          connect: ["http://tracker.example", "*", "https://*.example.com"],
          files: [
            "content/code/head.html",
            "content/CODE/",
            "goodfellow.config.tsx",
            "public/media/../../.env",
            "content/pages/",
          ],
          secrets: [
            "GITHUB_TOKEN",
            "NODE_OPTIONS",
            "lowercase",
            "CI_REGISTRY_PASSWORD",
            "BITBUCKET_STEP_OIDC_TOKEN",
            "VERCEL_TOKEN",
            "CLOUDFLARE_API_TOKEN",
            "NETLIFY_AUTH_TOKEN",
            "GOODFELLOW_SECRETS",
            "S3_KEY",
          ],
          read: [
            "../secrets",
            "/etc/passwd",
            ".git/config",
            "*",
            "content/*",
            ".env.local",
            "site/.dev.vars",
            "content/",
          ],
          write: ["../escape", "media/"],
        },
        screens: [{ id: "Settings", title: "Settings" }],
      }),
    ]);
    expect(problems.map((problem) => problem.code)).toEqual([
      "bad-connect",
      "bad-connect",
      "bad-file",
      "bad-file",
      "bad-file",
      "bad-file",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-secret",
      "bad-read",
      "bad-read",
      "bad-read",
      "bad-read",
      "bad-read",
      "bad-read",
      "bad-read",
      "bad-write",
      "bad-screen",
      "no-admin",
    ]);
    expect(
      pluginProblems([
        definePlugin({ name: "goodfellow-plugin-a", title: "A", mediaStorage: {} }),
        definePlugin({ name: "goodfellow-plugin-b", title: "B", admin: "./admin", mediaStorage: { maxBytes: -1 } }),
      ]).map((problem) => problem.code),
    ).toEqual(["no-admin", "bad-storage"]);
    expect(isPluginOrigin("http://localhost:4400")).toBe(true);
    expect(isPluginOrigin("https://storage.example.com/path")).toBe(false);
  });

  it("never lets a build step or task read git's folder or a file of secrets, in any letter case or spelling", () => {
    for (const path of ["content", "data/feeds.json", "public/media/"]) expect(isPluginReadPath(path), path).toBe(true);
    // Windows' and macOS's file systems take these for .env.local, .git and .dev.vars; GIT~1 is a Windows short
    // name; Windows drops a last dot or space, so `.. ` is `..`, and reads a colon as a drive or a stream.
    for (const path of [
      ".ENV.local",
      ".Env",
      ".GIT/config",
      ".DEV.VARS",
      "GIT~1/config",
      ".npmrc",
      "config/.NETRC",
      ".. /outside",
      "content. ",
      "C:/secrets",
      ".env:stream",
    ]) {
      expect(isPluginReadPath(path), path).toBe(false);
    }
  });

  it("never lets a build step write a pattern, the admin panel, its scripts, the host's rules, or Goodfellow's records", () => {
    for (const path of ["media/", "feeds/jobs.json", "data/admin.json"]) {
      expect(isPluginWritePath(path), path).toBe(true);
    }
    // `*` would let Node's --allow-fs-write take the whole built site; Vite's `assets/` holds the admin panel's code.
    for (const path of [
      "*",
      "media/*",
      "admin/index.html",
      "Admin/",
      "assets/admin.js",
      "_next/static/x.js",
      "_headers",
      "_Redirects",
      "admin.html",
      "_worker.js",
      "_worker.js/index.js",
      "_routes.json",
      "goodfellow-site.json",
      "goodfellow-build.json",
      "goodfellow-checks.json",
      "ADMIN~1/index.html",
      "../escape",
    ]) {
      expect(isPluginWritePath(path), path).toBe(false);
    }
    const problems = pluginProblems([
      definePlugin({
        name: "goodfellow-plugin-writer",
        title: "Writer",
        build: [{ id: "write", module: "./build" }],
        permissions: { write: ["*", "admin/", "media/"] },
      }),
    ]);
    expect(problems.filter((problem) => problem.code === "bad-write").map((problem) => problem.message)).toEqual([
      expect.stringContaining('"*"'),
      expect.stringContaining('"admin/"'),
    ]);
  });
});

describe("what a plugin's screens may use", () => {
  const permissions = storage.permissions;

  it("is the files and folders it declared, and nothing outside them", () => {
    expect(pluginMayUse(permissions, "content/media.json")).toBe(true);
    expect(pluginMayUse(permissions, "public/media/photo.jpg")).toBe(true);
    expect(pluginMayUse(permissions, "public/media/../../goodfellow.config.tsx")).toBe(false);
    expect(pluginMayUse(permissions, "content/site.json")).toBe(false);
    expect(pluginMayUse(permissions, "public/media/")).toBe(false);
    expect(pluginMayUse({ files: ["content/"] }, "content/code/head.html")).toBe(false);
    // Other spellings that Windows or macOS read as the same folder.
    for (const path of [
      "content/CODE/head.html",
      "content/co\u200cde/head.html",
      "content/Code",
      "content/\u200c/code/head.html",
    ]) {
      expect(isPluginFile(path), path).toBe(false);
      expect(pluginMayUse({ files: ["content/", path] }, path), path).toBe(false);
    }
    expect(isPluginFile("content/\u200c/")).toBe(false);
    expect(isPluginFile("content/codes/")).toBe(true);
    expect(isPluginFile("content/codes/list.json")).toBe(true);
    expect(pluginMayList(permissions, "public/media")).toBe(true);
    expect(pluginMayList(permissions, "content/pages/")).toBe(false);
  });
});

describe("a plugin's admin frame", () => {
  it("is beside the editor's frames, wherever they are", () => {
    expect(pluginFrameUrl("/admin/editor/", "goodfellow-plugin-s3")).toBe(
      "/admin/plugins/goodfellow-plugin-s3/index.html",
    );
    expect(pluginFrameUrl("/docs/admin/editor/", "x")).toBe("/docs/admin/plugins/x/index.html");
    expect(pluginFrameUrl("/__goodfellow/api/editor/", "x")).toBe("/__goodfellow/api/plugins/x/index.html");
  });

  it("reaches only the addresses the plugin declared, and runs only its own script", () => {
    expect(pluginPolicy(storage.permissions)).toContain("connect-src https://storage.example.com;");
    expect(pluginPolicy({})).toContain("connect-src 'none'");
    expect(pluginPolicy({})).toContain("script-src 'self';");
    const page = pluginFramePage({ permissions: {}, scripts: ["plugin.js"], stylesheets: ["plugin.css"] });
    expect(page.indexOf("Content-Security-Policy")).toBeLessThan(page.indexOf("plugin.css"));
    expect(page).toContain('<script src="plugin.js"></script>');
  });

  it("loads the theme's Google Fonts only where the plugin draws a page editor, as the editor's frames do", () => {
    expect(pluginPolicy({})).toContain("font-src 'self' data:");
    expect(pluginPolicy({})).not.toContain("googleapis");
    const editor = pluginPolicy({}, { editor: true });
    expect(editor).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;");
    expect(editor).toContain("font-src 'self' https://fonts.gstatic.com data:;");
    expect(editor).toContain("connect-src 'none'");
    const page = pluginFramePage({ permissions: {}, scripts: ["plugin.js"], stylesheets: [], editor: true });
    expect(page).toContain("https://fonts.gstatic.com");
  });

  it("shows media from where the site keeps it only in a page editor's frame, and reaches nothing there", () => {
    const media = ["https://media.example.org", "javascript:alert(1)"];
    const editor = pluginPolicy({}, { editor: true, media });
    expect(editor).toContain("img-src 'self' data: blob: https://media.example.org;");
    expect(editor).toContain("media-src 'self' blob: https://media.example.org;");
    expect(editor).toContain("connect-src 'none'");
    expect(editor).not.toContain("javascript");
    expect(pluginPolicy({}, { media })).not.toContain("media.example.org");
    // An origin the plugin may already reach isn't named twice.
    expect(pluginPolicy(storage.permissions, { editor: true, media: ["https://storage.example.com"] })).toContain(
      "img-src 'self' data: blob: https://storage.example.com;",
    );
    const page = pluginFramePage({ permissions: {}, scripts: [], stylesheets: [], editor: true, media });
    expect(page).toContain("https://media.example.org");
  });
});

describe("a plugin in the site's description", () => {
  it("lists what it may do, without its code, and reads back", () => {
    const description = describePlugin(storage);
    expect(description).toEqual({
      name: "goodfellow-plugin-storage",
      title: "Storage",
      version: "1.0.0",
      permissions: storage.permissions,
      id: "goodfellow-plugin-storage",
      admin: true,
      screens: [{ id: "settings", title: "Storage" }],
      build: [{ id: "upload", title: "Upload media" }],
      server: true,
    });
    const parsed = parseSiteDescription(
      JSON.stringify({
        version: 1,
        goodfellow: "0.6.0",
        content: {},
        root: { fields: {} },
        blocks: {},
        plugins: [description],
      }),
    );
    expect(parsed.ok && parsed.description.plugins?.[0]?.id).toBe("goodfellow-plugin-storage");
    const keeper = describePlugin({ ...storage, mediaStorage: { maxBytes: 5_000_000_000 } });
    expect(keeper.mediaStorage).toEqual({ maxBytes: 5_000_000_000 });
    const reread = parseSiteDescription(
      JSON.stringify({
        version: 1,
        goodfellow: "0.6.0",
        content: {},
        root: { fields: {} },
        blocks: {},
        plugins: [keeper],
      }),
    );
    expect(reread.ok && reread.description.plugins?.[0]?.mediaStorage).toEqual({ maxBytes: 5_000_000_000 });
  });

  it("says it draws a page editor, and what for: pages unless it says more", () => {
    const editor = definePlugin({
      name: "goodfellow-plugin-editor",
      title: "Another editor",
      admin: "goodfellow-plugin-editor/admin",
      editor: { title: "Another editor" },
    });
    expect(describePlugin(editor).editor).toEqual({ title: "Another editor", kinds: ["page"] });
    const everything = describePlugin({ ...editor, editor: { title: "All", kinds: ["page", "header", "template"] } });
    const reread = parseSiteDescription(
      JSON.stringify({
        version: 1,
        goodfellow: "0.6.0",
        content: {},
        root: { fields: {} },
        blocks: {},
        plugins: [everything],
      }),
    );
    expect(reread.ok && reread.description.plugins?.[0]?.editor).toEqual({
      title: "All",
      kinds: ["page", "header", "template"],
    });
    const codes = (plugin: Parameters<typeof pluginProblems>[0][number]) =>
      pluginProblems([plugin]).map((problem) => problem.code);
    expect(codes(editor)).toEqual([]);
    expect(codes({ ...editor, admin: undefined })).toEqual(["no-admin"]);
    expect(codes({ ...editor, editor: { title: "" } })).toEqual(["bad-editor"]);
    expect(codes({ ...editor, editor: { title: "Items", kinds: ["entry" as "page"] } })).toEqual(["bad-editor"]);
  });

  it("carries the options the site's config gave it, as JSON, and refuses ones that aren't", () => {
    const services = [{ id: "minio", name: "Our MinIO", endpoint: "https://minio.example.org" }];
    const described = describePlugin({ ...storage, options: { services } });
    expect(described.options).toEqual({ services });
    const reread = parseSiteDescription(
      JSON.stringify({
        version: 1,
        goodfellow: "0.6.0",
        content: {},
        root: { fields: {} },
        blocks: {},
        plugins: [described],
      }),
    );
    expect(reread.ok && reread.description.plugins?.[0]?.options).toEqual({ services });
    const codes = (options: unknown) =>
      pluginProblems([{ ...storage, options: options as Record<string, unknown> }]).map((problem) => problem.code);
    expect(codes({ services })).toEqual([]);
    expect(codes(["not", "an", "object"])).toEqual(["bad-options"]);
    expect(codes({ long: "x".repeat(20_000) })).toEqual(["bad-options"]);
  });
});
