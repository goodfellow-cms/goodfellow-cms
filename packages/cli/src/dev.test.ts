import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DevPluginFrames, dev, serveEditor, serveMedia, servePluginFrames } from "./dev.js";

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;

/** What a middleware does with a request: answers it, with its headers and text, or passes it on. */
async function handle(middleware: Middleware, url: string) {
  let passed = false;
  let body: string | undefined;
  let status = 200;
  const headers: Record<string, unknown> = {};
  const res = {
    statusCode: 200,
    setHeader(name: string, value: unknown) {
      headers[name.toLowerCase()] = value;
    },
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(data?: Buffer) {
      body = data?.toString() ?? "";
      return res;
    },
  };
  await middleware({ method: "GET", url } as IncomingMessage, res as unknown as ServerResponse, () => {
    passed = true;
  });
  return { passed, status: status !== 200 ? status : res.statusCode, body, headers };
}

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "goodfellow-dev-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("goodfellow dev", () => {
  it("stops before it starts anything where the custom CSS would make Tailwind load a file", async () => {
    await mkdir(join(root, "content", "styles"), { recursive: true });
    await writeFile(join(root, "content", "styles", "custom.css"), '@plugin "./x.mjs";\n');
    // No server or bundle starts, so nothing is left running: it stops before it even looks for the config.
    await expect(dev({ root })).rejects.toThrow(/custom CSS .* uses @plugin/);
  });
});

describe("goodfellow dev's media", () => {
  it("sends SVGs sandboxed, so one opened at the admin panel's address can't use the development API", async () => {
    await mkdir(join(root, "public", "media"), { recursive: true });
    await writeFile(join(root, "public", "media", "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
    const svg = await handle(serveMedia(root), "/media/logo.svg");
    expect(svg.body).toContain("<svg");
    expect(svg.headers["content-security-policy"]).toEqual(["object-src 'none'; base-uri 'self'", "sandbox"]);
    expect(svg.headers["x-content-type-options"]).toBe("nosniff");
    // However its address is spelled.
    const encoded = await handle(serveMedia(root), "/%6dedia/logo%2esvg");
    expect(encoded.passed).toBe(false);
    expect(encoded.headers["content-security-policy"]).toEqual(["object-src 'none'; base-uri 'self'", "sandbox"]);
  });

  it("sends nothing a link in the folder leads out of it to, while the folder itself may be a link", async () => {
    await mkdir(join(root, "content-repository", "media"), { recursive: true });
    await mkdir(join(root, "public"));
    await writeFile(join(root, "content-repository", "media", "photo.jpg"), "photo");
    await writeFile(join(root, ".env.local"), "SECRET=1");
    await symlink(join(root, ".env.local"), join(root, "content-repository", "media", "secret.jpg"));
    await symlink(join(root, "content-repository", "media"), join(root, "public", "media"));
    expect((await handle(serveMedia(root), "/media/photo.jpg")).body).toBe("photo");
    // Answered here, never passed on to Vite, which would follow the link.
    const secret = await handle(serveMedia(root), "/media/secret.jpg");
    expect(secret.passed).toBe(false);
    expect(secret.status).toBe(404);
    expect(secret.body).toBeFalsy();
    const out = await handle(serveMedia(root), "/media/%2e%2e%2f%2e%2e%2f.env.local");
    expect(out.passed).toBe(false);
    expect(out.status).toBe(404);
  });

  it("passes on an address it can't read rather than failing", async () => {
    expect((await handle(serveMedia(root), "//[")).passed).toBe(true);
  });
});

describe("goodfellow dev's frames", () => {
  it("sends the editor's frames from their own folder only, never the bundle's manifest beside it", async () => {
    await mkdir(join(root, "admin", "editor"), { recursive: true });
    await writeFile(join(root, "admin", "editor", "index.html"), "<p>Frame</p>");
    await writeFile(join(root, "editor-manifest.json"), "{}");
    const editor = serveEditor({ outDir: root, ready: Promise.resolve() });
    expect((await handle(editor, "/admin/editor/")).body).toBe("<p>Frame</p>");
    const manifest = await handle(editor, "/admin/editor/..%2f..%2feditor-manifest.json");
    expect(manifest.passed).toBe(true);
    expect(manifest.body).toBeUndefined();
  });

  it("sends a plugin's frame from its own folder only, never another plugin's", async () => {
    for (const id of ["goodfellow-plugin-a", "goodfellow-plugin-b"]) {
      await mkdir(join(root, "admin", "plugins", id), { recursive: true });
      await writeFile(join(root, "admin", "plugins", id, "index.html"), `<p>${id}</p>`);
      await writeFile(join(root, "admin", "plugins", id, "frame.js"), `run("${id}");`);
    }
    const asked: string[] = [];
    const frames = {
      outDir: root,
      ensure: async (id: string) => {
        asked.push(id);
        return true;
      },
    } as unknown as DevPluginFrames;
    const serve = servePluginFrames(frames);
    expect((await handle(serve, "/admin/plugins/goodfellow-plugin-a/")).body).toBe("<p>goodfellow-plugin-a</p>");
    const other = await handle(serve, "/admin/plugins/goodfellow-plugin-a/..%2fgoodfellow-plugin-b/frame.js");
    expect(other.passed).toBe(true);
    expect(other.body).toBeUndefined();
    expect(asked).toEqual(["goodfellow-plugin-a"]);
  });
});
