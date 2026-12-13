import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

describe("the site's name", () => {
  // New sites are made from this example, and owners rename them in Site Settings, which code can't follow.
  it("is never written into the code, only into the content", async () => {
    const { title } = JSON.parse(await readFile(join(ROOT, "content/site.json"), "utf8")) as { title: string };
    expect(title.length).toBeGreaterThan(0);
    const named: string[] = [];
    for (const folder of ["app", "blocks", "lib"]) {
      for (const name of await readdir(join(ROOT, folder), { recursive: true })) {
        if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
        if ((await readFile(join(ROOT, folder, name), "utf8")).includes(title)) named.push(join(folder, name));
      }
    }
    expect(named).toEqual([]);
  });
});
