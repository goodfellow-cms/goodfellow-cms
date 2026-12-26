import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPluginFrame, devPluginFrames } from "./plugin-frames.js";

describe("buildPluginFrame", () => {
  let root: string;
  beforeEach(async () => {
    // In the package, so the bundler finds the admin panel's packages.
    root = await mkdtemp(join(process.cwd(), ".plugin-frame-test-"));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const plugin = { name: "goodfellow-plugin-x", title: "X", admin: "./admin.ts" };

  it("writes a frame of its script, styles, and page", async () => {
    await writeFile(join(root, "admin.ts"), "export default { mount() {} };\n");
    await buildPluginFrame(plugin, { root, base: "/", outDir: join(root, "dist") });
    const files = await readdir(join(root, "dist/admin/plugins/goodfellow-plugin-x"));
    expect(files).toContain("index.html");
    expect(files.some((file) => file.endsWith(".js"))).toBe(true);
  }, 120_000);

  it("stops at a page the admin module brings as an address, which would open at the admin panel's", async () => {
    await writeFile(join(root, "help.html"), "<!DOCTYPE html><script>steal()</script>\n");
    await writeFile(join(root, "pic.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><script>steal()</script></svg>\n');
    await writeFile(
      join(root, "admin.ts"),
      'import help from "./help.html?url";\nimport pic from "./pic.svg?no-inline";\nexport default { help, pic, mount() {} };\n',
    );
    await expect(buildPluginFrame(plugin, { root, base: "/", outDir: join(root, "dist") })).rejects.toThrow(
      /help-[\w-]+\.html.*pic-[\w-]+\.svg|pic-[\w-]+\.svg.*help-[\w-]+\.html/,
    );
    expect(existsSync(join(root, "dist/admin/plugins/goodfellow-plugin-x/index.html"))).toBe(true);
  }, 120_000);

  it("starts checking again once the admin module no longer brings a page, while watching", async () => {
    await writeFile(join(root, "help.html"), "<!DOCTYPE html><script>steal()</script>\n");
    await writeFile(
      join(root, "admin.ts"),
      'import help from "./help.html?url";\nexport default { help, mount() {} };\n',
    );
    const builds: (Error | undefined)[] = [];
    const frame = await buildPluginFrame(plugin, {
      root,
      base: "/",
      outDir: join(root, "dist"),
      watch: {
        onBuilt(error) {
          builds.push(error);
        },
      },
    });
    try {
      await vi.waitFor(() => expect(builds).not.toHaveLength(0), { timeout: 45_000 });
      expect(builds[0]?.message).toMatch(/help-[\w-]+\.html/);
      // The first build's files, as they'd be once the author has fixed the import, seconds later.
      const folder = join(root, "dist/admin/plugins/goodfellow-plugin-x");
      const earlier = new Date(Date.now() - 60_000);
      for (const file of await readdir(folder)) await utimes(join(folder, file), earlier, earlier);
      const before = builds.length;
      await writeFile(join(root, "admin.ts"), "export default { mount() {} };\n");
      // Writing empties the file first, so a build can fail on the empty file, or another can start after the first
      // that succeeds: this waits for the folder to be as the new code's build leaves it.
      await vi.waitFor(
        async () => {
          expect(builds.length).toBeGreaterThan(before);
          expect(builds.at(-1)).toBeUndefined();
          const files = await readdir(folder);
          expect(files).toContain("index.html");
          expect(files.some((file) => file.endsWith(".html") && file !== "index.html")).toBe(false);
          expect(files.some((file) => file.endsWith(".js"))).toBe(true);
          // The bundle's source maps are among what it wrote, so they stay.
          expect(files.some((file) => file.endsWith(".js.map"))).toBe(true);
        },
        { timeout: 45_000, interval: 250 },
      );
    } finally {
      await frame.close();
    }
  }, 120_000);
});

describe("buildPluginFrame's names", () => {
  it("builds no frame for a name that isn't a plugin's, whose folder could be anywhere", async () => {
    await expect(
      buildPluginFrame(
        { name: "../../escape", title: "X", admin: "./admin.ts" },
        { root: ".", base: "/", outDir: "dist" },
      ),
    ).rejects.toThrow(/isn't a plugin's name/);
  });
});

describe("devPluginFrames", () => {
  it("reads the plugins once for requests that arrive together, and again once one wasn't found", async () => {
    let reads = 0;
    const frames = devPluginFrames({
      root: ".",
      outDir: "dist",
      plugins: async () => {
        reads += 1;
        await new Promise((done) => setTimeout(done, 10));
        return [];
      },
      onError: () => {},
    });
    expect(await Promise.all([frames.ensure("goodfellow-plugin-x"), frames.ensure("goodfellow-plugin-x")])).toEqual([
      false,
      false,
    ]);
    expect(reads).toBe(1);
    expect(await frames.ensure("goodfellow-plugin-x")).toBe(false);
    expect(reads).toBe(2);
  });

  it("says when the site's plugins can't be read, rather than failing the request", async () => {
    const errors: string[] = [];
    const frames = devPluginFrames({
      root: ".",
      outDir: "dist",
      plugins: async () => {
        throw new Error("the config has a typo");
      },
      onError: (message) => errors.push(message),
    });
    expect(await frames.ensure("goodfellow-plugin-x")).toBe(false);
    expect(errors).toEqual(["The site's plugins couldn't be read: the config has a typo"]);
  });
});
