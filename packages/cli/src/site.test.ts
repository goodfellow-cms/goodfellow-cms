import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { baseViteConfig, writeStylesEntries } from "./site.js";

describe("baseViteConfig", () => {
  it("points `@/` at the site's folder with forward slashes, which Vite needs on Windows", () => {
    const config = baseViteConfig("C:\\Users\\me\\site", "C:\\Users\\me\\site\\goodfellow.config.tsx", new Map());
    expect(config.resolve?.alias).toEqual([{ find: /^@\//, replacement: "C:/Users/me/site/" }]);
  });
});

describe("writeStylesEntries", () => {
  /** A site with a stylesheet and, where given, custom CSS. */
  async function site(customCss?: string) {
    const root = await mkdtemp(join(tmpdir(), "goodfellow-styles-"));
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/styles.css"), '@import "tailwindcss";\n');
    if (customCss !== undefined) {
      await mkdir(join(root, "content/styles"), { recursive: true });
      await writeFile(join(root, "content/styles/custom.css"), customCss);
    }
    return root;
  }

  it("imports the custom CSS after the site's stylesheet", async () => {
    const root = await site(".a { color: red; }\n");
    try {
      const entries = await writeStylesEntries(root, {} as never);
      expect(await readFile(entries.site, "utf8")).toBe(
        '@import "../../src/styles.css";\n@import "../../content/styles/custom.css";\n',
      );
      expect(await readFile(entries.preview, "utf8")).toBe('@import "../../src/styles.css";\n');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("stops where the custom CSS would make Tailwind load a file, such as @plugin's, which runs it", async () => {
    for (const css of [
      '@plugin "./x.mjs";\n',
      '@\\70lugin "./x.mjs";\n',
      '@config "../x.js";\n',
      '@import "./x.css";\n',
    ]) {
      const root = await site(css);
      try {
        await expect(writeStylesEntries(root, {} as never)).rejects.toThrow(/custom CSS .* uses @/);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  });
});
